<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Pacer presentation
- Keep both pacer variants driven by the measurement loop's phase and progress; switching presentation must not restart timing or RR recording.
- Build curve geometry in `src/lib/domain/pacer-curve.ts` with equal ramp x/y distances to preserve 45-degree slopes independently of phase durations.
- Keep the pacer presentation choice in the measurement URL so reloads preserve it without adding a new browser-storage data store.

## Mobile navigation
- Keep mobile navigation fixed to the viewport bottom with safe-area spacing and reserve content space above it, so controls remain reachable and unobscured; keep desktop navigation in the header.

## Evaluation method
- Bump `ANALYSIS_VERSION` in `src/lib/domain/types.ts` whenever the evaluation math changes; the results page recomputes stored evaluations with an older version from the raw RR data, which is never modified.
- Every metric reads beats through `expandCleanBeats` (`src/lib/signal/series.ts`), never `cleanedRR` directly, so rebuilt missed beats (`splitCount`) keep the time axis intact everywhere.
- Fields added to `AnalysisConfig` after release stay optional and get defaults in `evaluateSessionResonance`, because saved recordings carry the config snapshot they were made with.

## Android app (`expo/`)
- The phone app is standalone: it keeps its own measurements on the phone and shares no data with the web app, by the owner's choice; do not add a shared backend unless asked.
- `expo/lib/domain`, `expo/lib/signal`, `expo/lib/analysis` and `expo/lib/device/bleParser.ts` are copies of the same files under `src/lib`; change the evaluation math in both places and run both test suites (`bunx vitest run`, `bun test` in `expo/`), so web and phone give the same result.
- On the phone each measurement is one file (`expo/lib/storage/files.ts`) with a small index in AsyncStorage, because Android caps key-value storage far below the size of raw RR recordings.
- Bluetooth goes through the `BleAdapter` in `expo/lib/device/ble*.ts` (native library on the phone, Web Bluetooth in Quick view); screens never import the Bluetooth library directly, so a build without it shows a reason instead of crashing.
