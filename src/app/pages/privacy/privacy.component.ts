import { Component, OnInit } from '@angular/core';
import { SeoService } from '../../core/seo.service';
import { ConsentService } from '../../core/services/consent.service';

@Component({
    selector: 'app-privacy',
    templateUrl: './privacy.component.html',
    standalone: false
})
export class PrivacyComponent implements OnInit {

  constructor(private seo: SeoService, public consent: ConsentService) { }

  ngOnInit(): void {
    this.seo.update(
      'Privacy Policy & Accessibility Statement — Bhakti Pokhrel',
      'How bhaktipokhrel.com collects, uses and protects personal information, how Google AdSense cookies work, your ad choices and privacy rights (GDPR, CCPA/CPRA), and the site\'s WCAG 2.2 AA accessibility statement.',
      '/privacy'
    );
  }
}
