import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { signal } from '@angular/core';
import { Router } from '@angular/router';
import { finalize, timeout } from 'rxjs';

@Component({
  selector: 'app-signup',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './signup.component.html',
  styleUrl: './signup.component.css',
  host: { '[class.signup-form]':"view === 'form'", '[class.owner-verification]':'isOwner && step() === 2' },
})
export class SignupComponent {
  showPassword = false;
  private readonly http = inject(HttpClient);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly router = inject(Router);
  form = { fullName: '', email: '', password: '', phoneNumber: '', role: 'tenant' };
  view: 'choice' | 'form' = 'choice';
  permitImage = '';
  governmentIdImage = '';
  businessDocuments: string[] = [];
  step = signal(1);
  loading = false;
  errorMessage = '';

  chooseRole(role: 'tenant' | 'owner'): void {
    this.form.role = role;
    this.step.set(1);
    this.view = 'form';
    this.errorMessage = '';
  }

  backToRoleChoice(): void {
    this.view = 'choice';
    this.errorMessage = '';
  }

  get isOwner(): boolean {
    return this.form.role === 'owner';
  }
  next(): void {
    this.errorMessage = '';
    if (
      !this.form.fullName ||
      !this.form.email ||
      !this.form.phoneNumber ||
      this.form.password.length < 8
    ) {
      this.errorMessage = 'Complete your name, email, mobile number, and an 8-character password.';
      return;
    }
    this.step.set(2);
  }
  previous(): void {
    this.errorMessage = '';
    this.step.update((value) => Math.max(1, value - 1));
  }

  onPermitSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) {
      this.errorMessage = 'Choose an image file smaller than 5 MB.';
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      this.permitImage = String(reader.result);
      this.errorMessage = '';
    };
    reader.readAsDataURL(file);
  }

  onGovernmentIdSelected(event: Event): void {
    this.readImage(event, (image) => {
      this.governmentIdImage = image;
    });
  }
  onBusinessDocumentsSelected(event: Event): void {
    const files = Array.from((event.target as HTMLInputElement).files ?? []);
    if (
      files.length < 1 ||
      files.length > 5 ||
      files.some((file) => !file.type.startsWith('image/') || file.size > 5 * 1024 * 1024)
    ) {
      this.errorMessage = 'Upload 1–5 image documents, each smaller than 5 MB.';
      return;
    }
    Promise.all(files.map((file) => this.fileToImage(file))).then((images) => {
      this.businessDocuments = images;
      this.errorMessage = '';
      this.changeDetector.markForCheck();
    });
  }
  private readImage(event: Event, done: (image: string) => void): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file || !file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) {
      this.errorMessage = 'Choose an image smaller than 5 MB.';
      return;
    }
    this.fileToImage(file).then(image=>{ done(image); this.changeDetector.markForCheck(); });
  }
  private fileToImage(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  submit(): void {
    this.loading = true;
    this.errorMessage = '';
    if (this.form.role === 'owner' && (!this.governmentIdImage || !this.businessDocuments.length)) {
      this.loading = false;
      this.errorMessage = 'Upload a government-issued ID and at least one business document.';
      return;
    }
    this.http
      .post('http://localhost:5000/api/auth/signup', {
        ...this.form,
        permitImage: this.businessDocuments[0] || undefined,
        governmentIdImage: this.governmentIdImage || undefined,
        businessDocuments: this.businessDocuments,
        onboardingProfile: {},
      })
      .pipe(timeout({first:15_000}),finalize(()=>{ this.loading=false; this.changeDetector.markForCheck(); }))
      .subscribe({
        next: () => {
          this.loading = false;
          this.router.navigateByUrl('/auth/login');
        },
        error: (error) => {
          this.loading = false;
          this.errorMessage = error.name === 'TimeoutError' ? 'The request took too long. Please try again.' : error.error?.message ?? 'Unable to create account.';
        },
      });
  }

  openLogin(): void {
    this.router.navigateByUrl('/auth/login');
  }
}
