import { Component, OnInit } from '@angular/core';
import { SeoService } from '../../core/seo.service';

@Component({
    selector: 'app-home',
    templateUrl: './home.component.html',
    standalone: false
})
export class HomeComponent implements OnInit {

  constructor(private seo: SeoService) { }

  ngOnInit(): void {
    this.seo.update(
      'Bhakti Pokhrel — Software Engineer | Full-Stack .NET & Angular Developer',
      'Bhakti Pokhrel is a software engineer in Cincinnati, Ohio, building full-stack web applications with Angular, C#/.NET, Microsoft Azure and SQL Server. Portfolio, projects, resume and engineering blog.',
      '/'
    );
  }
}
