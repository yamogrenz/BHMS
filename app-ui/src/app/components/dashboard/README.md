# Dashboard organization

The dashboard root contains only its coordinating component and this guide.
Keep feature-specific UI, record types, and tests in their owning feature folder.

```text
dashboard/
  dashboard.component.ts       # Permissions, routing, data loading and cross-feature coordination
  dashboard.component.html     # Connects feature components and remaining dashboard sections
  layout/                      # Sidebar, header styles and notification badge state
  overview/{admin,owner,tenant}/
  properties/                  # Property records and management
  rooms/                       # Room records, inventory filters and capacity display
  bookings/                    # Owner/tenant booking UI and booking lifecycle rules
  leases/                      # Lease records, owner/tenant lists, editing and reactivation
  visits/                      # Visit records, details, editing and tenant actions
  users/                       # Account records, review and deletion tests
  payments/                    # Payment record types and rent reminder tests
  shared/                      # Controls used across feature areas
```

## Adding or changing a feature

- Keep a component's `.ts`, `.html`, `.css` and `.spec.ts` together in its named folder.
- Put record types and pure feature rules beside their feature, not in the dashboard component.
- Keep domain-focused dashboard integration tests in that feature's folder; keep component unit tests beside the component.
- Use `shared/` only for genuinely reusable UI, such as photo viewing, confirmation dialogs, filters and table scrolling.
- Existing app-wide services, payment flows, toolbar and Browse rooms remain at their established locations. Do not duplicate them here.
- Feature-owned global CSS is grouped under its feature's `styles/` folder, or beside its layout/overview component. It is still imported globally, in order, by `src/styles.css`. Component-scoped `.component.css` files remain beside their components. See `src/styles/README.md` for stylesheet ownership and cascade rules.
- Preserve existing filenames and selectors when moving code. Update direct imports and `templateUrl`/`styleUrls`; avoid compatibility re-export files that leave two apparent homes for a component.
- Extract remaining dashboard sections incrementally with typed inputs and outputs. Feature components should not inject their parent dashboard.

## Verification

From `app-ui`:

```powershell
npm run build
npm test -- --watch=false --include=src/app/components/**/*.spec.ts --include=src/app/services/**/*.spec.ts
```

From `app-backend`, `node tests/browser/responsive-layout.cjs` checks the built app with mocked API data.
Focused flags such as `--headers-only`, `--sidebar-cleanup-only` and `--owner-photos-only` exercise selected flows.
