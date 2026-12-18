import { Component, computed, input } from '@angular/core';
import { RoomCapacity, roomCapacityDescription, roomCapacityLabel, roomCapacityState } from '../../../../services/room-capacity';

@Component({
  selector: 'app-room-capacity',
  standalone: true,
  template: `
    @if (room().whole_room_capacity; as limit) {
      <div class="capacity-summary">
        <strong>Up to {{limit}} {{limit === 1 ? 'person' : 'people'}}</strong>
        <div class="room-capacity-caption">{{ availability().status }}</div>
      </div>
    } @else {
    <div class="capacity-summary" [attr.data-capacity-state]="availability().state" [title]="description()">
      <div class="capacity-heading">
        <strong class="room-capacity-value" [attr.aria-label]="description()">{{ label() }}</strong>
        <b class="capacity-pill">{{ availability().status }}</b>
      </div>
      @if (availability().known) {
        <div class="capacity-track" role="meter" aria-label="Occupied room slots" [title]="availability().meterDescription"
          [attr.aria-valuemin]="0" [attr.aria-valuemax]="availability().total"
          [attr.aria-valuenow]="availability().occupied" [attr.aria-valuetext]="availability().meterDescription">
          <div class="capacity-fill" [style.width.%]="availability().percentage"></div>
        </div>
      } @else {
        <div class="capacity-track" aria-hidden="true"></div>
      }
      <div class="room-capacity-caption">{{ availability().caption }}</div>
    </div>
    }
  `,
  styleUrl: './room-capacity.component.css',
})
export class RoomCapacityComponent {
  readonly room = input.required<RoomCapacity>();
  readonly label = computed(() => roomCapacityLabel(this.room()));
  readonly description = computed(() => roomCapacityDescription(this.room()));
  readonly availability = computed(() => {
    const { available, total } = roomCapacityState(this.room());
    const known = available !== null && total !== null && total > 0;
    const occupied = known ? total - available : null;
    const state = !known ? 'unknown' : available === 0 ? 'full' : available === total ? 'vacant' : 'partial';
    return {
      available, total, occupied, known, state,
      status: state === 'unknown' ? 'Updating' : state === 'full' ? 'Full' : state === 'vacant' ? 'Vacant' : 'Partial',
      percentage: known ? (total - available) / total * 100 : 0,
      meterDescription: known ? `${occupied} of ${total} slots occupied on active leases; ${available} slots available.` : 'Room availability is being refreshed.',
      caption: !known ? 'Checking availability' : available === 0 ? '0 slots available' : `${available} of ${total} slots available`,
    };
  });
}
