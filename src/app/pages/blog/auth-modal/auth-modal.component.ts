import { Component, EventEmitter, Output, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../core/services/auth.service';
import { DialogDirective } from '../../../shared/a11y/dialog.directive';
import { AnalyticsService } from '../../../core/services/analytics.service';

@Component({
    selector: 'app-auth-modal',
    templateUrl: './auth-modal.component.html',
    imports: [FormsModule, DialogDirective]
})
export class AuthModalComponent {
  private readonly analytics = inject(AnalyticsService);
  @Output() close = new EventEmitter<void>();
  @Output() authenticated = new EventEmitter<void>();

  isRegister = false;
  email = '';
  password = '';
  errorMsg = '';
  isLoading = false;

  constructor(public authService: AuthService) {}

  toggleMode(): void {
    this.isRegister = !this.isRegister;
    this.errorMsg = '';
  }

  onBackdropClick(event: MouseEvent): void {
    if ((event.target as HTMLElement).classList.contains('auth-modal-backdrop')) {
      this.close.emit();
    }
  }

  async signInWithGoogle(): Promise<void> {
    this.isLoading = true;
    this.errorMsg = '';
    try {
      await this.authService.signInWithGoogle();
      this.analytics.track('login', { method: 'google' });
      this.authenticated.emit();
      this.close.emit();
    } catch (err: any) {
      this.errorMsg = err.message || 'Google sign in failed.';
    } finally {
      this.isLoading = false;
    }
  }

  async submitEmailAuth(): Promise<void> {
    if (!this.email || !this.password) {
      this.errorMsg = 'Please enter both email and password.';
      return;
    }

    if (this.password.length < 6) {
      this.errorMsg = 'Password must be at least 6 characters.';
      return;
    }

    this.isLoading = true;
    this.errorMsg = '';
    try {
      if (this.isRegister) {
        await this.authService.registerWithEmail(this.email, this.password);
        this.analytics.track('sign_up', { method: 'email' });
      } else {
        await this.authService.signInWithEmail(this.email, this.password);
        this.analytics.track('login', { method: 'email' });
      }
      this.authenticated.emit();
      this.close.emit();
    } catch (err: any) {
      this.errorMsg = err.message || 'Authentication failed.';
    } finally {
      this.isLoading = false;
    }
  }
}
