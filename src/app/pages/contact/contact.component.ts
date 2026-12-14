import { Component, OnInit, inject } from '@angular/core';
import { SeoService } from '../../core/seo.service';
import { AnalyticsService } from '../../core/services/analytics.service';

@Component({
    selector: 'app-contact',
    templateUrl: './contact.component.html',
    standalone: false
})
export class ContactComponent implements OnInit {
  private readonly analytics = inject(AnalyticsService);
  name: string = '';
  email: string = '';
  subject: string = '';
  message: string = '';
  showSuccessMessage: boolean = false;
  formError: string = '';
  isSubmitting: boolean = false;

  // Anti-bot measures
  mathNum1: number = 0;
  mathNum2: number = 0;
  mathAnswer: number = 0;
  userMathAnswer: string = '';
  honeypot: string = ''; // Hidden field for bots

  // Rate limiting
  private lastSubmissionTime: number = 0;
  private readonly SUBMISSION_COOLDOWN = 30000; // 30 seconds

  constructor(private seo: SeoService) {
    this.generateMathQuestion();
  }

  ngOnInit(): void {
    this.seo.update(
      'Contact Bhakti Pokhrel — Software Engineer',
      'Contact software engineer Bhakti Pokhrel about full-stack engineering roles, collaborations or questions about an article.',
      '/contact'
    );
  }

  generateMathQuestion(): void {
    this.mathNum1 = Math.floor(Math.random() * 10) + 1;
    this.mathNum2 = Math.floor(Math.random() * 10) + 1;
    this.mathAnswer = this.mathNum1 + this.mathNum2;
  }

  validateEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  isFormValid(): boolean {
    const mathValid = !isNaN(parseInt(this.userMathAnswer)) && parseInt(this.userMathAnswer) === this.mathAnswer;
    return !!(
      this.name.trim() &&
      this.validateEmail(this.email) &&
      this.subject.trim() &&
      this.message.trim() &&
      mathValid &&
      !this.honeypot // Honeypot should be empty
    );
  }

  async submitForm(): Promise<void> {
    if (!this.isFormValid()) {
      return;
    }

    // Rate limiting check
    const now = Date.now();
    if (now - this.lastSubmissionTime < this.SUBMISSION_COOLDOWN) {
      this.formError = 'Please wait 30 seconds before sending another message.';
      return;
    }

    this.formError = '';
    this.isSubmitting = true;

    try {
      // Saved to Firestore; the site owner reads it on the admin page. The module loads only now.
      const { sendContactMessage } = await import('../../core/services/contact-message');
      await sendContactMessage({ name: this.name, email: this.email, subject: this.subject, message: this.message });

      this.analytics.track('generate_lead', { method: 'contact_form' });
      this.showSuccessMessage = true;
      this.resetForm();
      this.lastSubmissionTime = now;
    } catch (error) {
      console.error('Contact message failed:', error);
      this.formError = 'Sorry, your message could not be sent. Please try again, or email me directly at hello@bhaktipokhrel.com.';
    } finally {
      this.isSubmitting = false;
    }
  }

  resetForm(): void {
    this.name = '';
    this.email = '';
    this.subject = '';
    this.message = '';
    this.userMathAnswer = '';
    this.honeypot = '';
    this.formError = '';
    this.generateMathQuestion();
  }
}
