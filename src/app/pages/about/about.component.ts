import { Component, OnInit } from '@angular/core';
import { SeoService } from '../../core/seo.service';

@Component({
    selector: 'app-about',
    templateUrl: './about.component.html',
    standalone: false
})
export class AboutComponent implements OnInit {

  constructor(private seo: SeoService) { }

  ngOnInit(): void {
    this.seo.update(
      'About Bhakti Pokhrel — Software Engineer in Cincinnati, Ohio',
      'Bhakti Pokhrel is a Software Engineer II at MedPace in Cincinnati, Ohio, building full-stack web applications with Angular, C#/.NET, Azure and SQL Server. Background, certifications (AZ-900, DP-900) and skills.',
      '/about'
    );
  }
}
