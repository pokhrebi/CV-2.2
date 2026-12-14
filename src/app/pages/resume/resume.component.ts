import { Component, OnInit } from '@angular/core';
import { SeoService } from '../../core/seo.service';

@Component({
    selector: 'app-resume',
    templateUrl: './resume.component.html',
    standalone: false
})
export class ResumeComponent implements OnInit {
  copiedLink: boolean = false;
  activeFilter: string = 'all';

  readonly filterTabs = [
    { id: 'all', label: 'Full Resume' },
    { id: 'experience', label: 'Experience' },
    { id: 'skills', label: 'Skills' },
    { id: 'education', label: 'Education' },
    { id: 'certifications', label: 'Certifications' },
    { id: 'projects', label: 'Key Projects' }
  ];

  constructor(private seo: SeoService) { }

  ngOnInit(): void {
    this.seo.update(
      'Bhakti Pokhrel — Software Engineer Resume | Angular, .NET, Azure | Cincinnati, OH',
      'Resume of Bhakti Pokhrel, Software Engineer II in Cincinnati, Ohio: 4+ years building enterprise web applications with Angular, TypeScript, C#, .NET, Azure and SQL Server. Open to software engineering roles.',
      '/resume'
    );
  }

  setFilter(filterId: string): void {
    this.activeFilter = filterId;
  }

  printResume(): void {
    if (typeof window !== 'undefined') {
      window.print();
    }
  }

  async copyShareLink(): Promise<void> {
    try {
      const url = typeof window !== 'undefined' ? window.location.href : 'https://www.bhaktipokhrel.com/resume';
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
      }
      this.copiedLink = true;
      setTimeout(() => {
        this.copiedLink = false;
      }, 2500);
    } catch {
      // Fallback
      this.copiedLink = true;
      setTimeout(() => {
        this.copiedLink = false;
      }, 2000);
    }
  }
}
