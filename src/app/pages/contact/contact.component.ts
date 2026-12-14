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
      // Prepare contact data
      const contactData = {
        from_name: this.name,
        from_email: this.email,
        subject: this.subject,
        message: this.message,
        timestamp: new Date().toISOString()
      };

      // Open user's email client via mailto: (sends to owner's email)
      const ownerEmail = 'myphotosfirst@gmail.com';
      const subject = encodeURIComponent(`[Website] ${contactData.subject}`);
      const bodyLines = [
        `Name: ${contactData.from_name}`,
        `Email: ${contactData.from_email}`,
        '',
        contactData.message,
        '',
        `Sent: ${contactData.timestamp}`
      ];
      const body = encodeURIComponent(bodyLines.join('\n'));
      const mailto = `mailto:${ownerEmail}?subject=${subject}&body=${body}`;
      
      try {
        window.location.href = mailto;
      } catch {
        // Fallback if navigation blocked
      }

      this.analytics.track('generate_lead', { method: 'contact_form' });

      // Success
      this.showSuccessMessage = true;
      this.resetForm();
      this.lastSubmissionTime = now;

      // Hide success message after 5 seconds
      setTimeout(() => {
        this.showSuccessMessage = false;
      }, 5000);

    } catch (error) {
      console.error('Email sending failed:', error);
      this.formError = 'Sorry, there was an error preparing the message. Please try again later.';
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
