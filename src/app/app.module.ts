import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { AppRoutingModule } from './app-routing.module';

import { AppComponent } from './app.component';
import { NavbarComponent } from './core/navbar/navbar.component';
import { FooterComponent } from './core/footer/footer.component';
import { HomeComponent } from './pages/home/home.component';
import { AboutComponent } from './pages/about/about.component';
import { ProjectsComponent } from './pages/projects/projects.component';
import { ResumeComponent } from './pages/resume/resume.component';
import { ContactComponent } from './pages/contact/contact.component';
import { PrivacyComponent } from './pages/privacy/privacy.component';
import { CookieConsentComponent } from './shared/cookie-consent/cookie-consent.component';
import { NotFoundComponent } from './pages/not-found/not-found.component';
import { SkillsChartComponent } from './pages/about/skills-chart/skills-chart.component';
import { DialogDirective } from './shared/a11y/dialog.directive';

// The blog (and Firebase) lives in BlogModule, loaded on demand from AppRoutingModule.
@NgModule({
  declarations: [
    AppComponent,
    NavbarComponent,
    FooterComponent,
    HomeComponent,
    AboutComponent,
    ProjectsComponent,
    ResumeComponent,
    ContactComponent,
    PrivacyComponent,
    CookieConsentComponent,
    SkillsChartComponent,
    NotFoundComponent
  ],
  imports: [
    BrowserModule,
    FormsModule,
    AppRoutingModule,
    DialogDirective
  ],
  bootstrap: [AppComponent]
})
export class AppModule { }
