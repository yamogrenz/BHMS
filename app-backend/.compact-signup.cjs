const fs=require('node:fs');
const root='C:/Users/Acer/Desktop/CP/app-ui/src/app/';
function edit(file,before,after){const path=root+file,s=fs.readFileSync(path,'utf8');if(!s.includes(before))throw new Error('Missing anchor '+file+': '+before.slice(0,70));fs.writeFileSync(path,s.replace(before,after));}
edit('components/auth-shell/auth-shell.component.ts', "  styleUrl: './auth-shell.component.css',", "  styleUrls: ['./auth-shell.component.css', './signup-shell.css'],");
edit('components/auth-shell/auth-shell.component.ts','  get invitationLayout(): boolean {',"  get signUpLayout(): boolean {\n    return this.route.firstChild?.snapshot.routeConfig?.path === 'signup';\n  }\n\n  get invitationLayout(): boolean {");
edit('components/auth-shell/auth-shell.component.html','[class.sign-in-shell]="signInLayout"','[class.sign-in-shell]="signInLayout" [class.sign-up-shell]="signUpLayout" [class.compact-auth-shell]="signInLayout || signUpLayout"');
const shell=root+'components/auth-shell/auth-shell.component.css';fs.writeFileSync(shell,fs.readFileSync(shell,'utf8').replaceAll('.sign-in-shell','.compact-auth-shell').replace('/* Sign in fits the viewport; longer account forms keep their natural height. */','/* Compact account pages share viewport-aware branding and navigation. */'));
fs.writeFileSync(root+'components/auth-shell/signup-shell.css',`.sign-up-shell .login-card { max-width:580px; padding:24px 32px; }
.sign-up-shell .auth-card-navigation { margin-bottom:18px; }
@media(max-width:850px) { .sign-up-shell .login-card { max-width:500px; padding:20px 24px; } }
@media(max-height:700px) { .sign-up-shell .login-card { padding-top:12px; padding-bottom:12px; } .sign-up-shell .auth-card-navigation { margin-bottom:10px; } }
@media(max-width:359px) { .sign-up-shell .login-card { padding-left:18px; padding-right:18px; } }
@media(min-width:480px) and (max-height:500px) { .sign-up-shell .login-card { max-width:840px; padding:12px 24px; } .sign-up-shell .auth-card-navigation { margin-bottom:12px; } }
@media(min-width:480px) and (max-height:360px) { .sign-up-shell .login-card { padding-top:8px; padding-bottom:8px; } .sign-up-shell .auth-card-navigation { margin-bottom:8px; } }
`);
edit('auth/signup/signup.component.ts', "import { Component, inject }", "import { ChangeDetectorRef, Component, inject }");
edit('auth/signup/signup.component.ts', "import { Router } from '@angular/router';", "import { Router } from '@angular/router';\nimport { finalize, timeout } from 'rxjs';");
edit('auth/signup/signup.component.ts', "  styleUrl: './signup.component.css',", "  styleUrl: './signup.component.css',\n  host: { '[class.signup-form]':\"view === 'form'\", '[class.owner-verification]':'isOwner && step() === 2' },");
edit('auth/signup/signup.component.ts','  private readonly http = inject(HttpClient);','  private readonly http = inject(HttpClient);\n  private readonly changeDetector = inject(ChangeDetectorRef);');
edit('auth/signup/signup.component.ts',"    this.form.role = role;", "    this.form.role = role;\n    this.step.set(1);");
edit('auth/signup/signup.component.ts',"      this.errorMessage = 'Upload your business permit before submitting.';", "      this.errorMessage = 'Upload a government-issued ID and at least one business document.';");
edit('auth/signup/signup.component.ts',"      })\n      .subscribe({", "      })\n      .pipe(timeout({first:15_000}),finalize(()=>{ this.loading=false; this.changeDetector.markForCheck(); }))\n      .subscribe({");
edit('auth/signup/signup.component.ts',"          this.errorMessage = error.error?.message ?? 'Unable to create account.';", "          this.errorMessage = error.name === 'TimeoutError' ? 'The request took too long. Please try again.' : error.error?.message ?? 'Unable to create account.';");
edit('auth/signup/signup.component.ts',"      this.businessDocuments = images;\n      this.errorMessage = '';", "      this.businessDocuments = images;\n      this.errorMessage = '';\n      this.changeDetector.markForCheck();");
edit('auth/signup/signup.component.ts',"    this.fileToImage(file).then(done);", "    this.fileToImage(file).then(image=>{ done(image); this.changeDetector.markForCheck(); });");
edit('auth/signup/signup.component.html','<h2>How will you use KALIrent?</h2>', '<h2>Create your account</h2>');
edit('auth/signup/signup.component.html','Choose your account type to get the right signup form.', 'Choose how you’ll use KALIrent.');
edit('auth/signup/signup.component.html','Submit your identity documents first. Property details and rooms are set up after admin approval.', 'Verify your identity to start listing properties.');
edit('auth/signup/signup.component.html','Join the Kalibo boarding house workspace.', 'Find and book your next room in Kalibo.');
edit('auth/signup/signup.component.html','name="fullName"','name="fullName" autocomplete="name"');
edit('auth/signup/signup.component.html','name="email"','name="email" autocomplete="email"');
edit('auth/signup/signup.component.html','>Verified mobile number<input','>Mobile number<input');
edit('auth/signup/signup.component.html','name="phoneNumber"','name="phoneNumber" type="tel" autocomplete="tel"');
edit('auth/signup/signup.component.html','name="password"','name="password" autocomplete="new-password"');
edit('auth/signup/signup.component.html','<form (ngSubmit)', '<form [class.verification-step]="isOwner && step() === 2" (ngSubmit)');
edit('auth/signup/signup.component.html','<p class="form-message">', '<p class="form-message" role="alert">');
fs.writeFileSync(root+'auth/signup/signup.component.css',`:host { display:block; min-width:0; color:#172027; }
.login-heading .eyebrow { margin:0; color:#496660; font-size:.68rem; font-weight:800; letter-spacing:.12em; }
.login-heading h2 { margin:7px 0; font-size:clamp(1.45rem,2.2vw,1.8rem); line-height:1.2; letter-spacing:-.045em; }
.login-heading > p:last-child { margin:0; color:#53636c; font-size:.85rem; line-height:1.45; }
form { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px 14px; margin-top:18px; }
label { display:grid; min-width:0; align-content:start; gap:5px; color:#253a3d; font-size:.78rem; font-weight:700; }
input { box-sizing:border-box; width:100%; min-width:0; min-height:44px; border:1px solid #ccd9d8; border-radius:8px; padding:9px 11px; outline:none; background:#fff; color:#172027; font-size:16px; }
input:focus { border-color:#23837c; box-shadow:0 0 0 3px #e4f5f2; }
input[type=file] { padding:8px; font-size:.75rem; }
input[type=file]::file-selector-button { margin-right:6px; padding:5px 7px; border:0; border-radius:4px; background:#e6f2ef; color:#135e56; cursor:pointer; }
label small { color:#53636c; font-size:.7rem; font-weight:400; line-height:1.35; }
.stepper { display:flex; align-items:center; gap:8px; max-width:130px; margin-top:12px; }
.stepper span { display:grid; place-items:center; width:24px; height:24px; border-radius:50%; background:#e8edef; color:#53636c; font-size:.7rem; font-weight:800; }
.stepper span.current { background:#116d67; color:#fff; }
.stepper i { flex:1; height:2px; background:#dbe5e1; }
.step-copy { display:grid; grid-column:1/-1; gap:4px; color:#253a3d; }
.step-copy strong { font-size:.83rem; }
.step-copy span { color:#53636c; font-size:.74rem; line-height:1.4; }
.role-options { display:grid; gap:10px; margin-top:20px; }
.role-option { display:grid; grid-template-columns:36px minmax(0,1fr) auto; align-items:center; gap:12px; padding:14px; border:1px solid #d6e3de; border-radius:10px; background:#fff; text-align:left; cursor:pointer; }
.role-option:hover { border-color:#23837c; background:#edf7f3; }
.role-option strong,.role-option small { display:block; }
.role-option strong { color:#22333a; font-size:.88rem; }
.role-option small { margin-top:3px; color:#53636c; font-size:.75rem; line-height:1.4; }
.role-option > b { color:#14746d; font-size:1.15rem; }
.role-icon { display:grid; place-items:center; width:36px; height:36px; border-radius:8px; background:#e2f4ef; color:#176b65; font-weight:900; }
.role-icon.owner { background:#eeeaff; color:#6551a7; }
.primary,.secondary-button { min-height:44px; padding:10px 14px; border:0; border-radius:8px; font-size:.83rem; font-weight:800; cursor:pointer; }
.primary { grid-column:1/-1; background:#116d67; color:#fff; }
.primary:hover:not(:disabled) { background:#0c5752; }
.primary:disabled { opacity:.55; cursor:not-allowed; }
.wide { width:100%; margin:0; }
.secondary-button { border:1px solid #cbded8; background:#f1f7f4; color:#175d55; }
.secondary-button:hover { background:#dfede7; }
.verification-step .primary { grid-column:2; }
.form-message { grid-column:1/-1; margin:0; padding:9px 11px; border:1px solid #f0d0c8; border-radius:8px; background:#fff2ef; color:#9b3e32; font-size:.79rem; line-height:1.4; overflow-wrap:anywhere; }
.switch-copy,.back-choice { margin:16px 0 0; color:#53636c; text-align:center; font-size:.78rem; line-height:1.4; }
.link-button { padding:0; border:0; background:none; color:#116d67; font:inherit; font-weight:800; cursor:pointer; }
.link-button:hover { color:#0c5752; text-decoration:underline; }
.password-field { position:relative; display:block; width:100%; box-sizing:border-box; }
.password-field input { padding-right:46px; }
.password-toggle { position:absolute; top:50%; right:2px; transform:translateY(-50%); display:grid; place-items:center; width:40px; height:40px; padding:8px; border:0; border-radius:6px; background:transparent; color:#176b65; font-size:0; cursor:pointer; }
.password-toggle:hover { background:#edf5f2; }
.password-toggle::before { content:''; width:18px; height:12px; border:2px solid currentColor; border-radius:100%; background:radial-gradient(circle,currentColor 0 3px,transparent 4px); }
.password-toggle.visible::after { content:''; position:absolute; width:24px; height:2px; border-radius:2px; background:currentColor; transform:rotate(-45deg); }
button:focus-visible { outline:2px solid #23837c; outline-offset:3px; }
@media(max-width:479px) and (min-height:701px) { form { grid-template-columns:minmax(0,1fr); } .verification-step .primary { grid-column:auto; } }
@media(max-height:700px) {
  .login-heading .eyebrow { display:none; }
  .login-heading h2 { margin:0 0 5px; font-size:1.4rem; }
  .login-heading > p:last-child { font-size:.8rem; line-height:1.4; }
  form { margin-top:12px; gap:10px 12px; }
  .stepper { margin-top:8px; }
  .stepper span { width:22px; height:22px; }
  .switch-copy,.back-choice { margin-top:10px; }
  .role-options { margin-top:14px; gap:8px; }
  .role-option { padding:12px; }
}
@media(min-width:480px) and (max-height:500px) {
  :host(.signup-form) { display:grid; grid-template-columns:minmax(0,.75fr) minmax(0,1.25fr); gap:10px 20px; align-items:start; }
  :host(.signup-form) .login-heading { grid-column:1; grid-row:1; }
  :host(.signup-form) form { grid-column:2; grid-row:1/span 3; margin:0; gap:8px 10px; }
  :host(.signup-form) .stepper { grid-column:1; grid-row:2; margin:0; }
  :host(.signup-form) .back-choice { grid-column:1; grid-row:3; margin:0; text-align:left; }
  .login-heading h2 { font-size:1.3rem; }
  .role-options { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .role-option { gap:10px; }
  .step-copy span { font-size:.7rem; }
  .form-message { padding:7px 9px; font-size:.75rem; }
}
`);
edit('components/auth-shell/auth-shell.component.spec.ts', "expect(harness.routeNativeElement?.querySelector('.sign-in-shell')).not.toBeNull();", "expect(harness.routeNativeElement?.querySelector('.sign-in-shell')).not.toBeNull();\n    expect(harness.routeNativeElement?.querySelector('.compact-auth-shell')).not.toBeNull();");
edit('components/auth-shell/auth-shell.component.spec.ts', "await harness.navigateByUrl('/auth/signup');", "await harness.navigateByUrl('/auth/signup');\n    expect(harness.routeNativeElement?.querySelector('.sign-up-shell')).not.toBeNull();\n    expect(harness.routeNativeElement?.querySelector('.compact-auth-shell')).not.toBeNull();");
