import { Component } from '@angular/core';
import { SessionService } from '../services/session.service';
import { ConsentService } from '../services/consent.service';

@Component({
    selector: 'app-footer',
    templateUrl: './footer.component.html',
    standalone: false
})
export class FooterComponent {
  currentYear: number = new Date().getFullYear();

  constructor(
    public session: SessionService,
    public consent: ConsentService
  ) {}

  async signOut(): Promise<void> {
    try {
      await this.session.signOut();
    } catch (err) {
      console.error('Sign out error:', err);
    }
  }
}
