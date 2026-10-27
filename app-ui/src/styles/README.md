# Stylesheet ownership

`src/styles.css` is the single global entry registered in `angular.json`. It contains only ordered imports.

```text
src/
  styles.css
  styles/
    base/responsive.css             # Existing viewport, reflow and native element foundations
    shared/                         # Filters, bulk actions, new-record markers, interaction overrides
  app/components/dashboard/
    layout/*.css                    # Global dashboard shell, record layout and notification styles
    overview/admin/admin-overview.css
    properties/styles/*.css
    rooms/styles/*.css
    bookings/styles/*.css
    leases/styles/*.css
    visits/styles/*.css
    users/styles/*.css
```

## Where new rules belong

- Styles for one component stay beside its template in that component's `.component.css` file.
- Feature rules that intentionally span component boundaries belong in that feature's `styles/` folder and are imported once by `src/styles.css`.
- Cross-feature, app-wide rules belong in `styles/base/` or `styles/shared/`.
- The files imported by `src/styles.css` remain **global**, even when located beside a feature. Do not also add them to a component's `styleUrl`/`styleUrls`; Angular encapsulation and loading order would change their behavior.

## Cascade and responsive rules

- Preserve import order. Existing later overrides must continue to follow the rules they override.
- Keep new feature-specific media queries with their feature rules. The existing `base/responsive.css` was retained unchanged to preserve the current cascade; extract its older feature overrides only as a separately verified refactor.
- Keep `interaction-overrides.css` last; it preserves the final cursor, table scrollbar and native form-control behavior.
- Do not merge matching selectors across files or media queries without checking their order, specificity and conditions. A repeated selector can be an intentional override.
- No selectors or declarations were removed during the organization change. The flattened global CSS rule sequence was verified before and after the moves.

## Verification

From `app-ui`, run `npm run build` and the component/service tests. From `app-backend`:

```powershell
node --test tests/tooling/style-organization.test.js
node tests/tooling/style-organization.test.js --fingerprint
node tests/browser/responsive-layout.cjs --owner-photos-only
```

The style tests use PostCSS from the frontend's installed dependencies and do not access the application database.
