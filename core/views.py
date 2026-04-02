import csv
import json
from django.shortcuts import render, redirect, get_object_or_404
from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.core.exceptions import PermissionDenied
from django.views.decorators.http import require_POST
from django.contrib import messages
from django.http import JsonResponse, HttpResponse

from .models import Project, Membership, Annotation
from .forms import ProjectCreateForm, ProjectEditForm, InviteMemberForm


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def get_project_for_user(pk, user, owner_required=False):
    project = get_object_or_404(Project, pk=pk)
    membership = get_object_or_404(Membership, project=project, user=user)
    if owner_required and membership.role != 'owner':
        raise PermissionDenied
    return project, membership


# ---------------------------------------------------------------------------
# Project views
# ---------------------------------------------------------------------------

@login_required
def project_list(request):
    memberships = (
        Membership.objects
        .filter(user=request.user)
        .select_related('project')
        .order_by('-project__created_at')
    )
    projects = [m.project for m in memberships]
    return render(request, 'core/project_list.html', {'projects': projects})


@login_required
def project_create(request):
    if request.method == 'POST':
        form = ProjectCreateForm(request.POST, request.FILES)
        if form.is_valid():
            project = form.save(commit=False)
            project.owner = request.user
            project.pdf_filename = request.FILES['pdf_file'].name
            project.save()
            # Create owner membership
            Membership.objects.create(project=project, user=request.user, role='owner')
            return redirect('project_detail', pk=project.pk)
    else:
        form = ProjectCreateForm()
    return render(request, 'core/project_create.html', {'form': form})


@login_required
def project_detail(request, pk):
    project, membership = get_project_for_user(pk, request.user)
    members = Membership.objects.filter(project=project).select_related('user')
    return render(request, 'core/project_detail.html', {
        'project': project,
        'membership': membership,
        'members': members,
    })


@login_required
@require_POST
def project_delete(request, pk):
    project, _ = get_project_for_user(pk, request.user, owner_required=True)
    project.delete()
    messages.success(request, 'Project deleted.')
    return redirect('project_list')


# ---------------------------------------------------------------------------
# Membership / settings views
# ---------------------------------------------------------------------------

@login_required
def project_settings(request, pk):
    project, membership = get_project_for_user(pk, request.user, owner_required=True)
    members = Membership.objects.filter(project=project).select_related('user')
    invite_form = InviteMemberForm()
    edit_form = ProjectEditForm(instance=project)

    if request.method == 'POST':
        action = request.POST.get('action')

        if action == 'edit':
            edit_form = ProjectEditForm(request.POST, instance=project)
            if edit_form.is_valid():
                edit_form.save()
                messages.success(request, 'Project updated.')
                return redirect('project_settings', pk=pk)

        elif action == 'invite':
            invite_form = InviteMemberForm(request.POST)
            if invite_form.is_valid():
                invitee = invite_form.cleaned_data['username']  # already a User object
                if Membership.objects.filter(project=project, user=invitee).exists():
                    messages.warning(request, f'{invitee.username} is already a member.')
                else:
                    Membership.objects.create(project=project, user=invitee, role='member')
                    messages.success(request, f'{invitee.username} added to project.')
                return redirect('project_settings', pk=pk)

    return render(request, 'core/project_settings.html', {
        'project': project,
        'membership': membership,
        'members': members,
        'invite_form': invite_form,
        'edit_form': edit_form,
    })


@login_required
@require_POST
def remove_member(request, pk, uid):  # noqa: F811
    project, _ = get_project_for_user(pk, request.user, owner_required=True)
    # Prevent owner from removing themselves
    if uid == request.user.pk:
        messages.error(request, 'You cannot remove yourself as owner.')
        return redirect('project_settings', pk=pk)
    member = get_object_or_404(User, pk=uid)
    Membership.objects.filter(project=project, user=member).delete()
    messages.success(request, f'{member.username} removed from project.')
    return redirect('project_settings', pk=pk)


# ---------------------------------------------------------------------------
# Viewer (Step 6 — placeholder until PDF.js is wired up)
# ---------------------------------------------------------------------------

@login_required
def viewer(request, pk):
    project, membership = get_project_for_user(pk, request.user)
    return render(request, 'core/viewer.html', {'project': project, 'membership': membership})


# ---------------------------------------------------------------------------
# Annotation CRUD — JSON endpoints (Steps 7–10)
# ---------------------------------------------------------------------------

@login_required
def annotation_list(request, pk):
    project, _ = get_project_for_user(pk, request.user)
    page = request.GET.get('page')
    qs = project.annotations.select_related('author').order_by('created_at')
    if page:
        qs = qs.filter(page=page)
    data = [
        {
            'id': a.id,
            'type': a.annotation_type,
            'page': a.page,
            'comment': a.comment,
            'author': a.author.username,
            'selected_text': a.selected_text,
            'text_start': a.text_start,
            'text_end': a.text_end,
            'rect_x': a.rect_x,
            'rect_y': a.rect_y,
            'rect_w': a.rect_w,
            'rect_h': a.rect_h,
            'created_at': a.created_at.isoformat(),
        }
        for a in qs
    ]
    return JsonResponse({'annotations': data})


@login_required
@require_POST
def annotation_create(request, pk):
    project, _ = get_project_for_user(pk, request.user)
    atype = request.POST.get('type')
    page = request.POST.get('page')
    comment = request.POST.get('comment', '').strip()

    if atype not in ('text', 'rect') or not page or not comment:
        return JsonResponse({'error': 'Missing required fields.'}, status=400)

    kwargs = dict(
        project=project,
        author=request.user,
        annotation_type=atype,
        page=int(page),
        comment=comment,
    )

    if atype == 'text':
        kwargs['selected_text'] = request.POST.get('selected_text', '')
        raw_start = request.POST.get('text_start')
        raw_end = request.POST.get('text_end')
        kwargs['text_start'] = json.loads(raw_start) if raw_start else None
        kwargs['text_end'] = json.loads(raw_end) if raw_end else None
    else:
        for field in ('rect_x', 'rect_y', 'rect_w', 'rect_h'):
            val = request.POST.get(field)
            if val is None:
                return JsonResponse({'error': f'Missing {field}.'}, status=400)
            kwargs[field] = float(val)

    annotation = Annotation.objects.create(**kwargs)
    return JsonResponse({'status': 'ok', 'id': annotation.id})


@login_required
@require_POST
def annotation_delete(request, pk, aid):
    project, membership = get_project_for_user(pk, request.user)
    annotation = get_object_or_404(Annotation, pk=aid, project=project)
    if annotation.author != request.user and membership.role != 'owner':
        return JsonResponse({'error': 'Permission denied.'}, status=403)
    annotation.delete()
    return JsonResponse({'status': 'ok'})


# ---------------------------------------------------------------------------
# Export (Step 11)
# ---------------------------------------------------------------------------

@login_required
def export_json(request, pk):
    project, _ = get_project_for_user(pk, request.user)
    annotations = project.annotations.select_related('author').order_by('page', 'created_at')
    data = [
        {
            'id': a.id, 'page': a.page, 'type': a.annotation_type,
            'author': a.author.username, 'comment': a.comment,
            'selected_text': a.selected_text,
            'rect': {'x': a.rect_x, 'y': a.rect_y, 'w': a.rect_w, 'h': a.rect_h},
            'created_at': a.created_at.isoformat(),
        }
        for a in annotations
    ]
    response = JsonResponse(data, safe=False)
    response['Content-Disposition'] = f'attachment; filename="{project.name}-annotations.json"'
    return response


@login_required
def export_csv(request, pk):
    project, _ = get_project_for_user(pk, request.user)
    annotations = project.annotations.select_related('author').order_by('page', 'created_at')
    response = HttpResponse(content_type='text/csv')
    response['Content-Disposition'] = f'attachment; filename="{project.name}-annotations.csv"'
    writer = csv.DictWriter(response, fieldnames=[
        'id', 'page', 'type', 'author', 'comment',
        'selected_text', 'rect_x', 'rect_y', 'rect_w', 'rect_h', 'created_at',
    ])
    writer.writeheader()
    for a in annotations:
        writer.writerow({
            'id': a.id, 'page': a.page, 'type': a.annotation_type,
            'author': a.author.username, 'comment': a.comment,
            'selected_text': a.selected_text,
            'rect_x': a.rect_x, 'rect_y': a.rect_y,
            'rect_w': a.rect_w, 'rect_h': a.rect_h,
            'created_at': a.created_at.isoformat(),
        })
    return response
