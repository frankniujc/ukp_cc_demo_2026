from django import forms
from django.contrib.auth.forms import UserCreationForm
from django.contrib.auth.models import User
from .models import Project


class RegisterForm(UserCreationForm):
    class Meta:
        model = User
        fields = ('username', 'password1', 'password2')


class ProjectCreateForm(forms.ModelForm):
    class Meta:
        model = Project
        fields = ('name', 'description', 'pdf_file')
        widgets = {
            'description': forms.Textarea(attrs={'rows': 3}),
        }

    def clean_pdf_file(self):
        f = self.cleaned_data.get('pdf_file')
        if f and not f.name.lower().endswith('.pdf'):
            raise forms.ValidationError('Only PDF files are allowed.')
        return f


class ProjectEditForm(forms.ModelForm):
    class Meta:
        model = Project
        fields = ('name', 'description')
        widgets = {
            'description': forms.Textarea(attrs={'rows': 3}),
        }


class InviteMemberForm(forms.Form):
    username = forms.CharField(max_length=150, label='Username')

    def clean_username(self):
        username = self.cleaned_data['username']
        try:
            return User.objects.get(username=username)
        except User.DoesNotExist:
            raise forms.ValidationError(f'No user with username "{username}" found.')
