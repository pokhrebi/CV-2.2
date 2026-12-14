import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';

import { BlogListComponent } from './blog-list/blog-list.component';
import { BlogPostDetailComponent } from './blog-post-detail/blog-post-detail.component';
import { BlogEditorComponent } from './blog-editor/blog-editor.component';
import { BlogAdminComponent } from './blog-admin/blog-admin.component';
import { AuthModalComponent } from './auth-modal/auth-modal.component';
import { AdBannerComponent } from '../../shared/ad-banner/ad-banner.component';
import { DialogDirective } from '../../shared/a11y/dialog.directive';
import { SessionService } from '../../core/services/session.service';

const routes: Routes = [
  { path: '', component: BlogListComponent },
  { path: 'admin', component: BlogAdminComponent },
  { path: ':id', component: BlogPostDetailComponent }
];

/**
 * The blog and everything Firebase-backed. Loaded on demand (see AppRoutingModule), so the rest of the
 * site doesn't download Firebase, Firestore or the built-in articles.
 */
@NgModule({
  declarations: [
    BlogListComponent,
    BlogPostDetailComponent,
    BlogEditorComponent,
    BlogAdminComponent,
    AdBannerComponent
  ],
  imports: [
    CommonModule,
    FormsModule,
    RouterModule.forChild(routes),
    AuthModalComponent,
    DialogDirective
  ]
})
export class BlogModule {
  constructor(session: SessionService) {
    // Firebase is part of this chunk anyway; let the footer show the signed-in user
    session.load();
  }
}
