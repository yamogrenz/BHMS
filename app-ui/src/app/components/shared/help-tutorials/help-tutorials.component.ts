import { CommonModule } from '@angular/common';
import { Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild, signal } from '@angular/core';
import { User } from '../../../models';
import { quickTour, tutorialGuides, TutorialGuide } from './tutorial-guides';

interface TutorialProgress { introduced: boolean; completed: string[]; steps: Record<string, number>; }
const emptyProgress = (): TutorialProgress => ({introduced: false, completed: [], steps: {}});

@Component({
  selector: 'app-help-tutorials', standalone: true, imports: [CommonModule],
  templateUrl: './help-tutorials.component.html', styleUrl: './help-tutorials.component.css',
})
export class HelpTutorialsComponent implements OnChanges {
  @Input({required: true}) user!: User;
  @Output() readonly destinationRequested = new EventEmitter<string>();
  @Output() readonly dismissed = new EventEmitter<void>();
  @ViewChild('tutorialDialog', {static: true}) dialog!: ElementRef<HTMLDialogElement>;
  @ViewChild('tutorialTitle') heading?: ElementRef<HTMLElement>;
  readonly screen = signal<'welcome' | 'library' | 'guide'>('library');
  readonly selected = signal<TutorialGuide | null>(null);
  readonly stepIndex = signal(0);
  readonly progress = signal<TutorialProgress>(emptyProgress());
  readonly storageUnavailable = signal(false);
  guides: TutorialGuide[] = [];
  private accountKey = '';
  private opener?: HTMLElement;
  private role: 'owner' | 'tenant' = 'tenant';
  ngOnChanges(): void {
    const key = `kalirent:tutorials:v1:${this.user.id}:${this.user.role}`;
    if (key === this.accountKey) return;
    this.dialog?.nativeElement.close();
    this.accountKey = key;
    this.role = this.user.role === 'owner' ? 'owner' : 'tenant';
    this.guides = tutorialGuides(this.role);
    this.selected.set(null);
    this.stepIndex.set(0);
    this.progress.set(emptyProgress());
    this.storageUnavailable.set(false);
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) || 'null');
      if (saved && typeof saved === 'object') {
        const p = saved as Partial<TutorialProgress>;
        const known = new Set([...this.guides.map(g => g.id), 'quick-tour']);
        const steps: Record<string, number> = {};
        if (p.steps && typeof p.steps === 'object') {
          for (const [id, value] of Object.entries(p.steps)) {
            if (known.has(id) && Number.isInteger(value) && value >= 0 && value < 4) steps[id] = value;
          }
        }
        this.progress.set({introduced: p.introduced === true, steps, completed: Array.isArray(p.completed) ? p.completed.filter(id => typeof id === 'string' && known.has(id)) : []});
      }
    } catch { this.storageUnavailable.set(true); }
    if (this.dialog && !this.progress().introduced) this.show('welcome');
  }
  ngAfterViewInit(): void {
    if (!this.progress().introduced) this.show('welcome');
  }
  open(): void { this.show('library'); }
  private show(screen: 'welcome' | 'library'): void {
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.screen.set(screen);
    if (!this.dialog.nativeElement.open) this.dialog.nativeElement.showModal();
    this.focusTitle();
  }
  private focusTitle(): void { this.heading?.nativeElement.focus({preventScroll: true}); }
  private save(): void {
    try { localStorage.setItem(this.accountKey, JSON.stringify(this.progress())); }
    catch { this.storageUnavailable.set(true); }
  }
  close(): void {
    this.progress.update(p => ({...p, introduced: true}));
    this.save();
    this.dialog.nativeElement.close();
    if (this.opener?.isConnected) this.opener.focus({preventScroll: true});
    this.dismissed.emit();
  }
  cancel(event: Event): void { event.preventDefault(); this.close(); }
  start(guide: TutorialGuide, restart = false): void {
    this.selected.set(guide);
    this.stepIndex.set(restart || this.isComplete(guide.id) ? 0 : this.progress().steps[guide.id] || 0);
    this.screen.set('guide');
    this.progress.update(p => ({...p, introduced: true}));
    this.save(); this.focusTitle();
  }
  startTour(): void { this.start(quickTour(this.role), true); }
  isComplete(id: string): boolean { return this.progress().completed.includes(id); }
  library(): void { this.screen.set('library'); this.focusTitle(); }
  next(): void {
    const guide = this.selected(); if (!guide) return;
    if (this.stepIndex() === guide.steps.length - 1) {
      this.progress.update(p => ({...p, completed: [...new Set([...p.completed, guide.id])], steps: {...p.steps, [guide.id]: 0}}));
      this.save(); this.library(); return;
    }
    this.move(1);
  }
  move(delta: number): void {
    const guide = this.selected(); if (!guide) return;
    const index = Math.max(0, Math.min(guide.steps.length - 1, this.stepIndex() + delta));
    this.stepIndex.set(index);
    this.progress.update(p => ({...p, steps: {...p.steps, [guide.id]: index}}));
    this.save(); this.focusTitle();
  }
  goToFeature(): void {
    const target = this.featureTarget(); if (!target) return;
    this.close(); this.destinationRequested.emit(target.destination);
  }
  featureTarget() {
    const guide = this.selected(); if (!guide) return null;
    const step = guide.steps[this.stepIndex()];
    return step.target === undefined ? {destination:guide.destination, feature:guide.feature} : step.target;
  }
  completedCount(): number { return this.guides.filter(g => this.isComplete(g.id)).length; }
}
