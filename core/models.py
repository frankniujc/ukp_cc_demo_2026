from django.db import models
from django.contrib.auth.models import User


class Project(models.Model):
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    owner = models.ForeignKey(User, on_delete=models.CASCADE, related_name='owned_projects')
    pdf_file = models.FileField(upload_to='pdfs/')
    pdf_filename = models.CharField(max_length=200)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class Membership(models.Model):
    ROLE_CHOICES = [('owner', 'Owner'), ('member', 'Member')]

    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='memberships')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='memberships')
    role = models.CharField(max_length=10, choices=ROLE_CHOICES, default='member')
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('project', 'user')

    def __str__(self):
        return f'{self.user.username} → {self.project.name} ({self.role})'


class Annotation(models.Model):
    TYPE_CHOICES = [('text', 'Text Selection'), ('rect', 'Rectangle')]

    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='annotations')
    author = models.ForeignKey(User, on_delete=models.CASCADE, related_name='annotations')
    annotation_type = models.CharField(max_length=10, choices=TYPE_CHOICES)
    page = models.PositiveIntegerField()
    comment = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    # Text selection fields
    selected_text = models.TextField(blank=True)
    text_start = models.JSONField(null=True, blank=True)
    text_end = models.JSONField(null=True, blank=True)

    # Rectangle fields (fractions of page dimensions, 0.0–1.0)
    rect_x = models.FloatField(null=True, blank=True)
    rect_y = models.FloatField(null=True, blank=True)
    rect_w = models.FloatField(null=True, blank=True)
    rect_h = models.FloatField(null=True, blank=True)

    def __str__(self):
        return f'[{self.annotation_type}] p{self.page} by {self.author.username}'
