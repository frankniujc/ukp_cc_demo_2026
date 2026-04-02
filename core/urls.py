from django.urls import path
from . import views

urlpatterns = [
    path('', views.project_list, name='project_list'),
    path('new/', views.project_create, name='project_create'),
    path('<int:pk>/', views.project_detail, name='project_detail'),
    path('<int:pk>/delete/', views.project_delete, name='project_delete'),
    path('<int:pk>/settings/', views.project_settings, name='project_settings'),
    path('<int:pk>/members/<int:uid>/remove/', views.remove_member, name='remove_member'),
    # Steps 6–11 (added later)
    path('<int:pk>/viewer/', views.viewer, name='viewer'),
    path('<int:pk>/annotations/', views.annotation_list, name='annotation_list'),
    path('<int:pk>/annotations/create/', views.annotation_create, name='annotation_create'),
    path('<int:pk>/annotations/<int:aid>/delete/', views.annotation_delete, name='annotation_delete'),
    path('<int:pk>/export/json/', views.export_json, name='export_json'),
    path('<int:pk>/export/csv/', views.export_csv, name='export_csv'),
]
