# CozyUI — Technical Documentation

## Overview

CozyUI is a React-based web frontend for **ComfyUI**, a node-based graphical interface for AI model workflows. The application provides a tabbed interface for various generation workflows: Text-to-Image (T2I), Image-to-Video (I2V), Text-to-Video (T2V), Audio generation, and Upscaling.

**Tech stack:** React 19 + TypeScript, MUI (Material-UI), Redux Toolkit, react-hook-form, Dexie (IndexedDB), WebSocket for ComfyUI communication.

---

## Project Structure

```
public/api/          — ComfyUI workflow JSON files (one per tab)
public/conf/         — Configuration files (config.json, config.local.json)
src/
  api/               — API utilities (mergeType, utils)
  components/
    chat/            — Prompt-generation chat (ChatComponent, ChatMessage, prompts/)
    contexts/        — React contexts (WorkflowTabs, Tab, Filter, ResultOverride)
    controls/        — Reusable UI controls (inputs, buttons, layout)
    controls/mask_editor/ — Mask editor components
    history/         — History panel (IndexedDB, import/export)
    settings/        — Settings UI
    tabs/            — Individual workflow tabs (one per generation type)
  hooks/             — Custom React hooks
  i18n/              — Internationalization (node-polyglot)
  redux/             — Redux slices (config, progress, tab, preview)
```

---

## Architecture

### Entry Point — [`App.tsx`](src/App.tsx)

The app wraps everything in a layered provider hierarchy:

```
ThemeContext
  → I18nContextProvider
    → ConfigLoader (side-effect only — loads config)
    → TagLoader (side-effect only — loads autocomplete tags)
    → ResultOverrideContextProvider
      → WSReceiver (WebSocket listener)
      → VerticalBox
        → WorkflowTabsContextProvider
          → WorkflowTabs
            → [tab children — each <WFTab>]
          → Progress
          → InterruptButton
          → FilterContextProvider
            → HistoryPanel
            → SessionsPanel
            → PresetPanel
            → CustomTagsPanel
            → AppSettings
```

### Configuration Loading

[`ConfigLoader.tsx`](src/ConfigLoader.tsx) fetches three data sources in sequence:

1. **`conf/config.json`** — Main configuration defining all tabs, their API files, controls mapping, defaults, and result nodes.
2. **`conf/config.local.json`** — Local overrides (merged into main config).
3. **`/api/object_info`** — Fetched from the ComfyUI server at runtime; contains node class signatures (available options for each input).

Config is stored in Redux under `s.config`. The `loaded` array tracks initialization state.

**`object_info` is requested once per page load and never on its own afterwards — IMPORTANT.** That query runs with `staleTime: Infinity`, which is what keeps react-query's automatic refreshers — window focus, network reconnect, a remount — from re-requesting it: the ComfyUI container can start on demand, so every one of those background requests is a server the user never asked to wake. `ObjectReloadButton`, rendered next to the model and LoRA selectors, invalidates the query instead, and an invalidation refetches however fresh the cache is — that is the only refresh path. The other two sources are static files and carry the same `staleTime` for the ordinary reason that they never change under a running page.

### Tab System

Each workflow tab is defined by:

1. **React component** in `src/components/tabs/<Name>.tsx` — exports a `<WFTab>` element.
2. **API JSON** in `public/api/<name>.json` — ComfyUI workflow definition.
3. **Config entry** in `public/conf/config.json` under `tabs.<key>`.

Tabs are registered in [`App.tsx`](src/App.tsx) by adding `{NameTab}` inside `<WorkflowTabs>`.

#### [`WFTab`](src/components/WFTab.tsx) Component

```tsx
export type receiverParametersType = {
    name: string;
    weight?: number;
    acceptedTypes: string | string[];  // "images", "gifs", "audio"
};

// WFTab is a marker component — returns null, carries metadata
export const WFTab = ({}: {
    label: string;      // Display name
    value?: number | string;  // config.json key
    content: ReactNode; // The actual content
    group?: string;     // "T2I", "I2V", "T2V", etc.
    receivers?: receiverParametersType[];  // Data receivers from other tabs
}) => null;
```

#### [`WorkflowTabs`](src/components/WorkflowTabs.tsx)

The parent container that:
- Manages the active tab state via Redux (`s.tab`).
- Wraps each tab's `content` in `TabContextProvider` (provides `api`, `tab_name`, `controls`).
- Uses `react-hook-form` (`FormProvider`, `useWatch`) to manage all form state.
- Persists form state to IndexedDB for restoration.
- Provides `ValuesRestore` component that handles form initialization and state recovery.

---

## Configuration (config.json)

Located at [`public/conf/config.json`](public/conf/config.json).

### Top-level Structure

```typescript
type configType = {
    tabs: { [tabName: string]: tabConfigType };
    object_info: { [nodeClass]: { ... } };  // Fetched from ComfyUI API
    llm: { [key: string]: llmConfigType };  // LLM providers for chat
    lora_types: { [type: string]: loraDefaults };
    // ... other settings
};
```

### Tab Config (`tabConfigType`)

```typescript
type tabConfigType = {
    api: string;              // Path to API JSON (e.g., "api/flux.json")
    controls: {               // Maps control names to node fields
        [control: string]: controlType;
    };
    result: { id: string; type: string };  // OR array of such objects
    defaults?: Record<string, any>;         // Default values
    handler_options: {
        lora_params: { /* LoRA loader config */ };
        node_params: { /* Sampler/loader node refs */ };
    };
};
```

### Control Mapping (`controlType`)

```typescript
type controlType = {
    id: string;           // "handle" | "skip" | "NODE_ID"
    field: string;        // Input field name on the node
    order?: number;       // Execution order
    [key: string]: any;   // Extra params (node_id, output_node_id, etc.)
};
```

**`id` values:**
- `"handle"` — Dynamic control (LoRA, clip, etc.) — handled by special handlers.
- `"skip"` — Control is disabled.
- `"NODE_ID"` — Maps to a specific node in the API JSON.

### Result Definition

The `result` field can be:
- **Single object:** `{ id: "16", type: "gifs" }`
- **Array:** `[{ id: "16", type: "gifs" }, { id: "20", type: "images" }]`

`type` values: `"images"`, `"gifs"` (for videos), `"audio"`, `"text"` (the
output of a `PreviewAny` node — read with `useTextResult`, shown by
`TextResultPanel`; such a tab has no history entry, history is written by the
media result controls).

---

## API JSON Files

Located at [`public/api/`](public/api/).

### Structure

```json
{
  "1": {
    "inputs": { "field_name": "value_or_reference" },
    "class_type": "NodeClassName",
    "_meta": { "title": "Human Readable Name" }
  },
  "2": {
    "inputs": { "image": ["1", 0] },
    "class_type": "AnotherNodeClass"
  }
}
```

### Conventions

- Node IDs are **string numbers**.
- References use `["NODE_ID", output_index]` format (e.g., `["1", 0]`).
- `class_type` must match a ComfyUI custom node class.
- `_meta.title` is used for UI display.
- The workflow is modified at runtime — control values replace literal inputs.

---

## Redux State

### `s.config` — Configuration and Connection State

```typescript
// Key fields:
tabs: { ... };           // Merged config from config.json + local overrides
object_info: { ... };    // ComfyUI node signatures
client_id: string;       // WebSocket client ID
api: string;             // ComfyUI API base URL
loaded: [boolean, boolean]; // [mainConfigLoaded, localConfigLoaded]
```

### `s.tab` — Active Tab State

```typescript
// Key fields:
tab: string;             // Currently active tab name
result: {               // Generation results per tab
    [tabName]: {
        [resultId]: {
            [type]: [{ url, filename, ... }]
        }
    }
};
params: {               // Pending restore action
    action: 'RESTORE' | null;
    tab: string;
    values: object;
};
```

### `s.progress` — Generation Progress

```typescript
// Key fields:
status: 'IDLE' | 'RUNNING' | 'FINISHED';
progress: { value: number; max: number };
currentNode: string;
queue: number;
```

### `s.preview` — Preview Frames

```typescript
// Key fields:
frames: ImageBitmap[];  // Binary frames from WebSocket
length: number;
rate: number;
```

---

## Hooks

### Core Hooks

| Hook | File | Purpose |
|------|------|---------|
| [`useAPI()`](src/hooks/useAPI.ts) | `useAPI.ts` | Returns `tabConfigType` for the current tab |
| [`useControl(name)`](src/hooks/useAPI.ts) | `useAPI.ts` | Returns `controlType` for a specific control name |
| [`useFindNode(class)`](src/hooks/useAPI.ts) | `useAPI.ts` | Finds a unique node by class type |
| [`useResult()`](src/hooks/useResult.ts) | `useResult.ts` | Returns generation results for current tab |
| [`useResultParam()`](src/hooks/useResult.ts) | `src/hooks/useResult.ts` | Returns result config (id, type, filename, url) |
| [`useWatchForm(name)`](src/hooks/useWatchForm.ts) | `useWatchForm.ts` | Get watched form value with fallback |
| [`useWebSocket(url, ...)`](src/hooks/useWebSocket.ts) | `useWebSocket.ts` | WebSocket with auto-reconnect |
| [`useCurrentTab()`](src/hooks/useCurrentTab.ts) | `useCurrentTab.ts` | Get current tab info |
| [`useSetDefaults()`](src/hooks/useSetDefaults.ts) | `useSetDefaults.ts` | Set form defaults from config |
| [`useRestoreValues()`](src/hooks/useRestoreValues.ts) | `useRestoreValues.ts` | Restore values from IndexedDB |
| [`useSettingEditor(name)`](src/hooks/useSetting.ts) | `useSetting.ts` | Editable setting as `[value, setValue]` — see "Editable settings fields" under Settings |
| [`useAPI()`](src/hooks/useAPI.ts) | `useAPI.ts` | Get config for current tab |

### Tab Context

[`TabContext`](src/components/contexts/TabContextProvider.tsx) provides:
- `api` — The API JSON for current tab
- `tab_name` — Current tab name
- `controls` — Control mapping from config
- `workflow` — Full workflow object
- `setDefaults` — Function to reset form

---

## Internationalization (i18n)

Located in [`src/i18n/`](src/i18n/).

Uses **node-polyglot** library with dynamic locale loading.

```typescript
// src/i18n/I18nContext.tsx
export const createPolyglot = (locale: string, updater?: () => void) => {
    const polyglot = new Polyglot({ locale });
    polyglot.extend(en);  // Base English translations
    import(`./locales/${locale}.ts`).then((m) => {
        polyglot.extend(m.default);  // Dynamic locale override
    });
    return polyglot;
};
```

**Available locales:** [`locales.ts`](src/i18n/locales.ts) — `en`, `ru`.

**Usage:**
```tsx
const tr = useTranslate();
tr('some.key.path');  // Returns translated string
tr('some.key', { param: value });  // With interpolation
```

**Locale files:**
- [`src/i18n/locales/en.ts`](src/i18n/locales/en.ts) — English base
- [`src/i18n/locales/ru.ts`](src/i18n/locales/ru.ts) — Russian overrides

**`tooltip` props are keys into the `help` namespace, not text — IMPORTANT.** [`HelpButton`](src/components/controls/HelpButton.tsx) looks the string up as `help.<tooltip>`, so a control passes `tooltip='sampler'` and the sentence lives in `help.sampler` of both locale files. Passing an already translated string (`tooltip={tr('controls.x')}`) makes the lookup miss, and polyglot answers with the key it was given — the user reads the sentence with `help.` glued in front of it. [`src/i18n/helpKeys.test.ts`](src/i18n/helpKeys.test.ts) pins both halves: every `tooltip='…'` in the sources has a `help` entry in en and in ru, and no `tooltip={tr(` anywhere.

**Every translation key asked for anywhere in the sources must resolve in both locales — IMPORTANT.** Polyglot answers a missing key with the key itself, so a typo or a dropped locale entry ships a raw `some.key.path` label instead of failing. [`src/i18n/translationKeys.test.ts`](src/i18n/translationKeys.test.ts) is the static gate (and `yarn build` runs vitest, so it fails the build): every literal `tr('…')` / `translate('…')` / `crashTranslate('…')` call — ternary branches included — exists in en AND in ru; the two locale files define exactly the same key sets (a key added to en but not to ru is "not translated" even though nothing errors); and every dynamic `` tr(`prefix.${value}`) `` site must be registered in the test's `dynamicDomains` ledger with the concrete keys it can produce (closed domains are derived from their source of truth — `statusEnum`, the `Setting*` call sites; genuinely open domains like control names are marked `open` and left to the runtime `onMissingKey` recorder in [`testUtils.ts`](src/testUtils.ts), which fails any component test that renders a missing key). A new dynamic call site fails the test until registered, and a ledger entry that matches no call site fails until removed.

---

## WebSocket Communication

[`WSReceiver`](src/components/WSReceiver.tsx) listens to ComfyUI WebSocket at `/ws?clientId=...`.

### Message Types Handled

| Message Type | Action |
|-------------|--------|
| `execution_success` | Generation completed — prune the tab's leftover results, reset progress |
| `execution_start` | Generation started — set status to RUNNING |
| `executed` | Node executed — add result, drop the cache tokens of the files it wrote, update preview |
| `progress` | Generation progress — update progress bar |
| `status` | Queue status — update queue info |
| `new_queue` | Queue changed |
| Binary frames | Only a preview frame is decoded and dispatched; any other binary message is dropped — see below |

### Binary frames carry several senders' layouts — IMPORTANT

Every binary message on `/ws` begins with ComfyUI's 4-byte event id
(`protocol.BinaryEventTypes`: 1 preview image, 3 progress text, …) and what
follows is laid out by whoever sent it. The one layout this app draws is
VideoHelperSuite's latent preview: `1`, `1`, the frame index, the node id padded
to 16 bytes, then the JPEG — 32 header bytes. [`previewFrameIndex`](src/utils/previewFrame.ts)
reads the index out of that, and returns `null` for anything else, so the length
test runs before the reads: a `TextGenerate` node — the prompt upsampler of both
P-H3 image tabs — streams the text decoded so far (`server.send_progress_text`:
a node-id length, the node id, the chunk), and the first chunk of a caption is
usually empty or one character, so that message is ten bytes. Reading a fixed
header off it read past the end of the buffer, the `RangeError` escaped
`onmessage`, and the page came down mid-generation.

`createImageBitmap` has a `catch` for the same reason: a frame this browser
cannot decode costs the live preview, not the run.

### Dispatched Redux Actions

- `setProgress`, `setCurrentNode`, `setGenerationStart`, `setGenerationEnd`
- `setStatus`, `setStatusMessage`, `setConnected`, `setQueue`
- `addResult`, `pruneResults`, `clearPrompt`
- `setFrame`, `initPreview`

---

## Controls Library

All reusable controls are in [`src/components/controls/`](src/components/controls/).

### Layout

| Component | Purpose |
|-----------|---------|
| [`Layout`](src/components/controls/Layout.tsx) | Root container |
| `GridLeft` | Left column (controls) |
| `GridRight` | Right column (results) |
| `GridBottom` | Bottom bar (action buttons) |

### Input Controls

| Control | Purpose | Key Props |
|---------|---------|-----------|
| `PromptInput` | Text prompt with tag autocomplete | `name`, `placeholder` |
| `WidthHeight` | Image/video dimensions | `defaultWidth`, `defaultHeight` |
| `SliderInput` | Numeric slider | `name`, `defaultValue`, `min`, `max`, `step` |
| `SeedInput` | Seed with randomize button | `name`, `defaultValue` |
| `ModelSelectAutocomplete` | Model dropdown with search | `name`, `type` |
| `LoraInput` | LoRA loader with strength | `name`, `type`, `classNameOverride` |
| `ToggleInput` | Boolean toggle | `name`, `defaultValue` |
| `SelectInput` | Dropdown select | `name`, `options` |
| `AdvancedSettings` | Collapsible advanced section | children |

### Result Controls

| Control | Purpose |
|---------|---------|
| `ImageResult` | Display generated image |
| `VideoResult` | Display generated video |
| `AudioResult` | Display generated audio |
| `TextResultPanel` | Collapsible panel with a text result (`useTextResult`) and an optional action on it |
| `CopyTextButton` | Put a piece of generated text on the clipboard |
| `SendResultButton` | Send result to another tab |
| `DownloadImageButton` | Download generated file |

### Mask Editor

Located in [`src/components/controls/mask_editor/`](src/components/controls/mask_editor/):
- [`MaskEditor.tsx`](src/components/controls/mask_editor/MaskEditor.tsx) — Main editor component
- [`useMaskBrush.ts`](src/components/controls/mask_editor/useMaskBrush.ts) — Brush logic hook
- [`MaskEditorFullscreenToolbar.tsx`](src/components/controls/mask_editor/MaskEditorFullscreenToolbar.tsx) — Toolbar
- [`MaskEditorControls.tsx`](src/components/controls/mask_editor/MaskEditorControls.tsx) — Brush controls

---

## Media playback — one file at a time — IMPORTANT

Media is rendered from a dozen places (the result panel of every tab, the
history panel, the compare dialog, the arena, the previews of the uploaded
files) and nothing else ties them together: a video left playing on another tab
keeps going while the file that has just been generated starts, and where that
other file is playing is not always on screen. So
[`playbackGuard`](src/utils/playbackGuard.ts) makes every element that starts
playing **claim the page**, and pauses everything else that is playing.

- **Sound is not the point.** A muted video is paused like any other, and a
  muted video that starts takes the page too: the rule is one file at a time,
  not one sound at a time.
- **It is a document-level listener, not a hook.** `play` does not bubble, so
  it is caught in the capture phase on the `document` — every media element of
  the page is seen, portals (the lightbox) included, and no component has to
  opt in. Every path arrives there: the native controls, an `autoPlay`
  attribute, and the `play()` a component calls itself. `main.tsx` installs it
  once, before the first render.
- **Two attributes say what the listener cannot know.** `data-playback-group`
  puts elements in one claim, exempt from each other, while an outsider still
  takes the whole claim down: the compare dialog's two candidates
  (`data-playback-group='compare'`) and the arena's mirrored A/B pair
  (`'arena'`, only while the sync wiring is on) play side by side.
  `data-playback-ignore` keeps an element out entirely — the notification and
  connection blips ([`NotificationSound`](src/components/controls/NotificationSound.tsx),
  [`WSReceiver`](src/components/WSReceiver.tsx)) and the looping model preview
  in [`ModelOption`](src/components/controls/ModelOption.tsx) are chrome, not
  playback: they neither take the page from a file nor get frozen by one.
- **A component that mirrors play/pause has to know whose pause it got.** The
  guard marks what it paused (`isPausedByGuard`), cleared when that element
  plays again. [`DiffViewer`](src/components/history/DiffViewer.tsx) and
  [`ArenaDialog`](src/components/history/arena/ArenaDialog.tsx) both replay a
  pause on the other candidate, and mirroring a pause the guard made would
  restart that half and take the page back — so both skip those.
- Tests: [`playbackGuard.test.ts`](src/utils/playbackGuard.test.ts) (jsdom has
  no media engine, so the stubs there carry their own paused flag and fire the
  events a real element would).

---

## History Panel

Located in [`src/components/history/`](src/components/history/).

Uses **Dexie** (IndexedDB wrapper) for local storage.

| File | Purpose |
|------|---------|
| [`db.ts`](src/components/history/db.ts) | Database schema definition |
| [`HistoryPanel.tsx`](src/components/history/HistoryPanel.tsx) | Main panel component |
| [`HistoryCard.tsx`](src/components/history/HistoryCard.tsx) | Single history item |
| [`HistoryCardContent.tsx`](src/components/history/HistoryCardContent.tsx) | Card content (params preview) |
| [`filter.ts`](src/components/history/filter.ts) | Filter logic |

### Dexie filtering patterns — IMPORTANT

IndexedDB has no query planner; one cursor walks one index. Multi-criteria filtering is done client-side:

- **Multi-filter = index query per criterion + PK intersection.** `pkFromFilter` in `filter.ts` runs one indexed query per active filter (`.where(field).equals/startsWith/between`) and intersects the resulting primary-key arrays in JS. All filterable fields MUST stay indexed (`timestamp`, `type`, `model`, `mark`, `*words`, `tab`) so the path never degrades to a full scan. The `group` filter has no stored field: `pkFromFilter` resolves it to the tabs of that group (via `workflowTabGroups` from `WorkflowTabsContext`, passed as its 2nd argument) and queries `.where('tab').anyOf(tabs)`.
- **Distinct index values (index-only, no record loading)** — `distinctModels()` in [`filter.ts`](src/components/history/filter.ts), used by `HistoryPanel` to list the model-filter options:
  ```ts
  const keys = await db.taskResults
      .where('model')
      .between(undefined, undefined, true, true) // full index range → Collection
      .keys(); // index keys, duplicates included
  const models = [...new Set(keys as string[])].filter((m) => !!m).sort();
  ```
  `keys()` and `primaryKeys()` are `Collection` methods, not `Table` or `WhereClause` methods — `table.primaryKeys()` is not a function, and `where(field)` alone is still a `WhereClause`. A value method (`equals`, `between`, `anyOf`, `startsWith`) or `toCollection()` / `orderBy()` is what yields the `Collection`. `keys()` opens `openKeyCursor` with the plain `next` direction, so it walks only the index B-tree (record objects are NOT loaded); distinctness is done in JS with a `Set`.
- **NEVER `uniqueKeys()`.** It is `keys()` with the `nextunique` cursor direction, and WebKit throws `UnknownError: Unable to open cursor` when such a cursor is opened on a database that has no rows — after which every later operation on that database stops completing, until its files are deleted. On Safari/iOS that kills the live query, React unmounts the page, and the user's database is left unusable. `distinctModels.test.ts` pins both properties: no `nextunique` direction and no value cursor.
- **NEVER full-scan `taskResults` for filter options** (`.filter(...).toArray()` without a limit): records carry `data?: Blob` (generated files when `save_outputs_locally` is on), so an unbounded scan loads all media into memory. Page result queries always use `.limit(page_size)`.
- Dexie tests run against `fake-indexeddb` (polyfill via `import 'fake-indexeddb/auto'`; jsdom has no IndexedDB) — see `distinctModels.test.ts`.

---

## Settings

Located in [`src/components/settings/`](src/components/settings/).

| File | Purpose |
|------|---------|
| `AppSettings.tsx` | Main settings panel |
| `LanguageSelect.tsx` | Language switcher |
| `HiddenTabs.tsx` | Configure visible/hidden tabs |
| `NotificationSetting.tsx` | Notification sound settings |
| `Version.tsx` | App version display |
| `ResetDatabaseButton.tsx` | Typed-phrase reset of the whole local database |

### Irreversible actions need more than OK — IMPORTANT

`ResetDatabaseButton` deletes the entire IndexedDB — history with the files saved with it, copies of uploaded inputs, saved form values, sessions, presets, chat logs and settings — and it is the in-app recovery for a database that stopped answering (see the WebKit wedge under "Dexie filtering patterns"). Its dialog keeps the delete button dead until the user types `settings.reset_database_phrase`: the expected text is the same translated string the dialog displays, so a translation cannot move the two apart, and the comparison ignores case and surrounding spaces.

Deleting a database is blocked while any tab holds a connection to it, and a blocked deletion never completes by itself — and the page offering the button is normally that tab. So the deletion is attempted with a timeout, and when it does not answer, [`src/utils/resetDatabase.ts`](src/utils/resetDatabase.ts) leaves a flag in `sessionStorage` (not in the database — that is the thing being deleted) and reloads; `main.tsx` runs `runPendingDatabaseReset()` before rendering, at the one moment when nothing has connected to the database yet. If even that fails, the crash overlay tells the user to clear the site data at the OS level, which is the only route left.

### Editable settings fields bind to `useSettingEditor` — IMPORTANT

A stored setting lives in IndexedDB and reaches React through `useLiveQuery`, i.e. one tick later than the keystroke. Binding an input's `value` straight to `useStringSetting`/`useNumberSetting` therefore breaks editing anywhere but at the end of the text: right after the keystroke React restores the DOM value to the prop it still holds — the previous one — and the typed text comes back from the database immediately after; each of those programmatic `input.value` writes puts the caret at the end of the field.

```tsx
const [url, setUrl] = useSettingEditor(settings.llm_url);

<TextField value={url} onChange={(e) => setUrl(e.target.value)} />
```

[`useSettingEditor`](src/hooks/useSetting.ts) keeps a local draft and releases it as soon as the stored value catches up with it, so writes made anywhere else still reach the field. Read-only consumers of a setting keep using `useStringSetting`/`useNumberSetting`.

Numeric settings use [`SettingNumber`](src/components/settings/SettingNumber.tsx), which leaves the text alone while the user types and settles when the field is left: a value outside the declared `min`/`max` is clamped, an empty or unparseable box falls back to the default. Settings are stored as text, so the row can also arrive holding junk — from a settings import, from an older build — and a consumer left to guess reads a negative retention as "delete sooner" while it behaves as "keep forever". Read-only consumers use `useNumberSetting`, which likewise reads a blank or unparseable row as the default instead of handing over a `NaN` that compares false against everything; the range stays the field's business, since the hook has no way to know one. The browser's number behavior (range, spinner step) belongs on `slotProps.htmlInput`: `slotProps.input` is the wrapper component and puts those attributes on its `<div>`.

To test caret behavior, the keystroke must reach React's value tracker: set the value through the prototype setter (`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, …)`) and only then `fireEvent.change(input)` — assigning `input.value` directly is invisible to React, and the test silently passes without any `onChange` running. See [`src/hooks/useSetting.test.tsx`](src/hooks/useSetting.test.tsx).

---

## Export and import

What the user has built travels between installations as a `.zip`: one `export.json` (the manifest, deflated) plus `files/<uuid>` for every binary payload. The mechanism is in [`src/utils/export/`](src/utils/export/), the controls in [`src/components/export/`](src/components/export/).

| File | Purpose |
|------|---------|
| [`format.ts`](src/utils/export/format.ts) | The archive format: `Manifest`, `RawRecord`, blob hoisting (`{ $file: uuid }` tokens ↔ `File`), `manifestDomains` |
| [`archive.ts`](src/utils/export/archive.ts) | The zip itself — fflate streamed out entry by entry, media stored and JSON deflated (see `policyFor`) |
| [`domain.ts`](src/utils/export/domain.ts) | The domain registry and the collect → restore pipeline |
| [`ExportImportButtons.tsx`](src/components/export/ExportImportButtons.tsx) | The Export / Import pair, plus the dialog that reports the work |
| [`DomainsExportImport.tsx`](src/components/export/DomainsExportImport.tsx) | Settings: one archive carrying a choice of domains |
| [`DomainPicker.tsx`](src/components/export/DomainPicker.tsx) | The checkbox dialog both of them show |
| [`ExportItemButton.tsx`](src/components/export/ExportItemButton.tsx) | A single preset / session / refmod, quiet and quick |

**Export and Import live in the settings, once, for all the domains together — IMPORTANT.**
A section does not offer an archive of its own. What a single item can still do is go out on its own — a preset, a session, a refmod — through the export button on its card, which is a different thing: that shares one thing, it does not move a section.

**Buttons belong in the body of an accordion, never in its summary — IMPORTANT.**
A summary is a button, so a control placed there folds the section on the very click that opened its dialog, and a control that opens a dialog always opens one. The body keeps the two apart; labels rather than icons keep what can move out and in visible.

**A domain is one entry in `DOMAINS` — IMPORTANT.**
[`domain.ts`](src/utils/export/domain.ts) holds the registry: the tables it owns (parent first, then its file children), how to `collect` its records, how to `count` its items, and whether the export dialog offers it switched on. The dialogs, the exporter and the importer read everything from there, so a new section is one entry plus its label — and adding a domain means all three at once: an `export.domain_<id>` string in **both** locales, and the `export.domain_${domain}` entry of the `dynamicDomains` ledger in [`translationKeys.test.ts`](src/i18n/translationKeys.test.ts), which fails until the new key is listed there. `DOMAIN_ORDER` is the order they are listed in everywhere.

**An archive names the domains it carries, and writes only the ones asked for.**
`Manifest.domains` is a list, so one zip carries several sections; `restore` routes every record back to its domain (`domainOfTable`) and skips the ones the user did not pick. An archive written before this — which named a single `domain` — still reads, through `manifestDomains`. Exporting from Settings asks what to put in with everything switched on except history (`defaultOn`: it carries the generated files and dwarfs the rest), and the same dialog answers an import that found more than one domain in the archive; an archive holding a single domain imports without a question. The counts next to the names come from the archive (`recordsPerDomain`, parent rows only), not from the database — the archive is what is about to be written. A section that holds nothing is not written even when it was picked: the dialog lists it so the user knows it can travel, and its count says it is empty. `domainsInRecords` is what the manifest ends up naming, so an archive never names an empty domain — and when nothing at all was gathered, no file is written either, just a notice saying there was nothing to export. An archive that arrives with no records is answered the same way rather than by the database, which refuses a transaction over an empty scope with `InvalidAccessError`.

**Writing back is per-table, not per-archive.** History is additive (`id` dropped, so a re-import appends); every other domain is keyed by its own id, so importing the same archive twice leaves one copy. `customTags` is keyed by the tag name — the phrase the completion inserts — so a re-import updates the tag rather than parking a second one next to it.

**Every step says what it is doing, and stopping one really stops it — IMPORTANT.**
Reading the database, packing the archive, reading an archive, writing it back: the dialog names the step and how far it has come, and Interrupt ends the run where it stands. A cancelled export downloads nothing — the flag is checked at each step, and once more just before the archive is handed to the browser; history is read in batches of 200 primary keys precisely so the bar moves and the stop lands during the read rather than only after it. A cancelled import leaves the database exactly as it was, because the write is one transaction that gets rolled back. Both leave a notice that stays up long enough to be read, since the dialog the work ran in closes at the same moment — without it a cancelled run and a finished one look alike.

---

## Tag completion

Two IndexedDB tables feed the popup that expands what is being typed into a tag:

| Table | Written by | Contents |
|-------|------------|----------|
| `db.tags` | [`TagAutocomplete.tsx`](src/components/controls/TagAutocomplete.tsx) parses `public/tags/danbooru.csv` once, the first time the table is found empty | ~140k danbooru tags: `name`, category `color`, usage `score`, `alias`, search `index` |
| `db.customTags` | the user, through [`CustomTagsPanel`](src/components/tags/CustomTagsPanel.tsx) | tags of the user's own: `name` (what gets inserted, and the primary key), `alias`, search `index`, `updatedAt` |

**The menu opens on an explicit slash, and a tag answers to any word of its name or of any of its aliases — IMPORTANT.**
Completion is a shortcut menu, not a live dictionary: it answers only to a fragment that starts with `/`, so an ordinary word that happens to be a prefix of a tag opens nothing over it. [`buildTagIndex`](src/utils/tagIndex.ts) builds the multi-valued `*index` from the name and the aliases, splitting on `_` and on spaces and lower-casing; a shortcut that keeps the danbooru habit of a leading slash (`/fsn`) is indexed without it, because the completion drops the slash before the lookup. `wordsOf` in [`useTagsController.ts`](src/hooks/useTagsController.ts) applies the mirror rule: the leading slash is dropped, the rest is split into words, and every word must be the prefix of some indexed word — so `/single static shot` answers to `/single`, to `/shot` and to `/sss`. The per-word queries are intersected starting from the first word's matches; seeding that intersection with an empty list makes every multi-word lookup come back empty.

**The user's own tags come first, and the chat sees nothing else.**
`useTagsController({ customOnly })` queries `db.customTags` and, unless `customOnly`, `db.tags`; the custom ones are put in front (sorted by name, no `score` to show them), the danbooru ones follow most-used-first, and the whole list is cut at the `tag_number` setting. The chat is written in ordinary sentences, where a 140k-entry list of picture tags is noise, so it passes `customOnly: true` and is gated per tab by `custom_tags_chat_tabs` (default: every tab), while the prompt field is gated by `tag_completion` + `tag_enabled_tabs`.

**Both fields share [`useTagCompletion`](src/hooks/useTagCompletion.ts)** — the keystrokes (arrows and PageUp/PageDown move, Tab/Enter accept, Escape closes) and the replacement of the token being typed. They differ in two things only: which tags they offer, and what follows the inserted tag (`separator` — `', '` in the prompt field, nothing in the chat, where a comma would land in the middle of a sentence). While a tag is highlighted, Enter belongs to the popup — in the chat that is the difference between expanding a shortcut and sending a half-typed sentence to the model.

**The fragment comes from the field, and whether the menu is open is derived — IMPORTANT.**
`useTagCompletion` reads what is being completed on the field's `input` event, never from a keystroke. A key handler has to wait for the browser to apply the key and can only guess when — `setTimeout` is a guess — so the menu runs a keystroke behind the field, intermediate fragments disappear when keys arrive faster than the guesses, and a pasted or IME-composed shortcut is not a keystroke at all. `input` is the browser saying the text changed, and it arrives with the text as it stands. The listener is on the `document` in the capture phase because the field can mount long after the hook did (the chat's input is inside a collapsed accordion) and a ref gives no notice when it is filled.
`useTagsController` then keeps three things — the fragment, the answer that belongs to that fragment, and the fragment the menu was dismissed on — and computes `open` from them. An `open` flag cannot be kept honest: closing it for one fragment leaves it stale for the next, and a keystroke that leaves the fragment as it was cannot be asked to reopen anything, which is how a menu closed once stayed closed over a shortcut typed again. Naming the fragment an answer belongs to is also what stops a flash — a list a previous lookup left behind answers to another fragment, so it is not shown for this one, and the menu opens when the lookup answers. Editing the text re-arms a dismissed menu; Escape and blur only dismiss the fragment they were on.

[`CustomTagsPanel`](src/components/tags/CustomTagsPanel.tsx) is the accordion at the bottom of the page, next to History, Sessions and Presets, where the user writes their own tags: a phrase and the shortcuts that lead to it. A rename is a delete plus a put in one transaction, and a name already taken is refused rather than allowed to overwrite the tag that had it first — the name is what the completion inserts, so two tags of one name would leave one of them unreachable.

**The popup scrolls only itself — IMPORTANT.** The highlighted tag is kept in view by [`keepInView`](src/components/controls/utils.ts), which scrolls the nearest ancestor that scrolls — the `Popper`, capped in height — and stops there. `scrollIntoView` would walk every ancestor up to the page, and a Popper is mounted at the document origin and only placed once it has been measured, so the page gets dragged to the top of the document and back the moment a suggestion appears.

---

## Prompt-Generation Chat (LLM)

Located in [`src/components/chat/`](src/components/chat/). Optional assistant chat that generates and refines prompts for generation tabs, wired to an OpenAI-compatible API.

### LLM Configuration

Top-level `llm` section of `public/conf/config.json` (type `llmConfigType` in `src/redux/config.ts`):

```json
"llm": {
    "apiKey": "your-api-key",
    "baseURL": "https://.../v1",
    "model": "",
    "modelVision": "",
    "supportsVideo": false,
    "temperature": 1.0
}
```

- `model` — text model. The chat renders null unless it is set.
- `modelVision` — used whenever a message carries media parts (or non-string content). Required whenever `mediaFields` is used.
- `supportsVideo` — when `true`, videos from `mediaFields` of kind `video` are attached to the first message. Default is `false`; enable in `config.local.json`.

### Components and Hooks

| File | Purpose |
|------|---------|
| [`ChatComponent.tsx`](src/components/chat/ChatComponent.tsx) | Accordion chat: the section selector, the media the first message carries, and which prompt each section answers with |
| [`ChatSection.tsx`](src/components/chat/ChatSection.tsx) | One conversation: message list, CONNECTING/THINKING indicators, input, send / history / clear / abort buttons |
| [`ChatHistoryMenu.tsx`](src/components/chat/ChatHistoryMenu.tsx) | The dropdown of dialogs this section has filed away: take one, delete one (asked) |
| [`ChatMessage.tsx`](src/components/chat/ChatMessage.tsx) | Single message: text (`pre-wrap`) + wrapping media row (image thumbs and compact videos — 100px, no controls, click to play/pause) |
| [`prompts/*.ts`](src/components/chat/prompts/) | System prompts per mode: `minimaxH3T2V.ts`, `minimaxH3I2V.ts`, `minimaxH3R2V.ts`, `aceMusicFlash.ts`, plus `editing.ts` — the paragraph that turns any of them into an editing prompt |
| [`useOpenAIChat.ts`](src/hooks/useOpenAIChat.ts) | Chat state, streaming, `sendMessage(content, context?, media?)` (which imports the system prompt it sends — see "Chat system prompts are lazy chunks"), `load(messages)` to hand a stored dialog back to the chat, per-tab-and-section IndexedDB persistence (`db.chatLogs`) |
| [`useChatState.ts`](src/hooks/useChatState.ts) | The chat's own UI state that outlives its components: the question typed but not sent (`db.chatDrafts`, per section) and the section a tab was last left in (`db.chatSections`) |
| [`useChatHistory.ts`](src/hooks/useChatHistory.ts) | The archived dialogs of one tab and section: `listChatHistory`, `archiveSection` (files the dialog and trims to the limit), `takeChat` (reads one and removes it), `trimChatHistory` |
| [`useStructuredPromptReceiver.ts`](src/hooks/useStructuredPromptReceiver.ts) | Splits one structured chat answer into the several form fields it belongs to — see "One answer, several fields" |
| [`useMessageProcessor.ts`](src/hooks/useMessageProcessor.ts) | `processUserMessage(text, media?)` → message with processed media parts |
| [`useImageProcessor.ts`](src/hooks/useImageProcessor.ts) | `processImage` (fetch → JPEG → `image_url` base64), `processVideo` (fetch → `input_video` base64) |
| [`useImageURL.ts`](src/hooks/useImageURL.ts) | `useImageURLs` — filenames → `/api/view` URLs (a `noCache` token kept per file, see "Result Handling") |

### `ChatComponent` Props

```tsx
// src/components/chat/chatAssets.ts — the type the resolver reads
export type mediaFieldType = {
    name: string;        // Form field name
    kind: 'image' | 'video' | 'audio';
    itemField?: string;  // For array fields: the entry property holding the filename
    idbMod?: boolean;    // Ref-mod field: never attached, its rows lend <Subject N>
};

<ChatComponent
    promptFieldName='prompt'   // Form field that receives the generated prompt
    mediaFields={[...]}        // Optional — files attached to the first message
    systemPrompt={...}         // Generation prompt — imported when a generation starts
    transformFirstMessage={fn} // Optional — rewrite of the first user message
    extractText={fn}           // Optional — the user's own words back out of it
    editing={{                 // Optional — what the editing section does
        systemPrompt,          //   with this tab's fields; every field left
        transformFirstMessage, //   out stays the shared one (see below)
        extractText,
    }}
/>
```

- `mediaFields` extraction is [`resolveAttachments`](src/components/chat/chatAssets.ts), and it is the only implementation of it: a string field yields one item, an array field yields `entry[itemField]` per entry, a row flagged `skip_chat` or naming no file is dropped, an image-kind field holding a video or audio file is dropped, a video-kind or audio-kind field is dropped when the provider was not told it takes that modality, and a field holding reference mods is never attached (a mod conditions the run through latents and owns no caption label, so showing its cover only invites the model to cite it). It also drops a row the run does not use — `skip`, or a row that reaches the run only as an anchor — because an attached asset the caption may never name is what makes a model account for it anyway. The resolver returns each survivor with its 1-based `position` among the attachments of its kind and the `row` it came from, which is what lets a caption label name a thumbnail and lets the mapping notice when a label is no longer the N-th of its kind. The first-message transforms of the H3 tabs call the same resolver, so the two halves cannot disagree.
- Media is attached **only to the first user message** of a dialog — and each section holds its own dialog, so each one's first message gets the attachments.
- Re-editing a dialog is done with the **edit button of its first message**, which is why there is no "start over" button of its own: it puts that message's text back in the input and drops everything after it.
- Chat logs persist per tab **and section** in IndexedDB and survive page reloads. A session carries the generation dialog only (`useSaveSession`, `SnapshotApplier`); RESET clears every section of the tab.

### A chat is two dialogs, not one — IMPORTANT

Every chat has a **generation** section and an **editing** section. They are separate conversations: separate messages, separate in-flight request, separate `db.chatLogs` record (`id` = `generation` / `editing`), separate history. `ChatSection` is mounted `key={mode}`, so switching swaps the conversation rather than rewriting it — which is the whole point: an editing exchange must not pollute the dialog that produced the prompt, and neither has to be thrown away to start the other.

- The editing section of a tab that says nothing about it **revises `promptFieldName`**: the first message is `// instruction` + `// prompt` (read with `getValues` at send time, not a watched value), and the answer replaces the field.
- **The editing message carries the state the prompt was written for — `// current`, not a summary of it.** Where the tab has a generation `transformFirstMessage`, editing calls *that* with the current field value and sends the result verbatim: the very message the standing prompt was generated from, `length=` / `aspect=` / `// mapping:` / `edited_image=` / `speakers=` lines and all, with the prompt on its `description=` line. Rebuilding the context per section would drift from the generation one and, more concretely, would edit blind: "make it vertical" with no `aspect=` to read is a guess, and `Picture N` labels that no longer name the attached thumbnails are worse than no labels. The `// current` lines are the form's state and never part of the answer (`prompts/editing.ts` says so); an instruction that asks for a different state is answered by writing the prompt *for* that state, since the user sets the field next.
- Its system prompt is **the tab's own generation prompt with `prompts/editing.ts` appended** — not a separate editing prompt. The generation prompt is what defines the shape of a correct answer for that tab (six sections for R2V, `<|speaker:N|>` tags for Drama3, `// style` + `// lyrics` for YuE2); an editing prompt written from scratch would drift from it and edit the answer out of the workflow. Both halves are lazy chunks and both are cached, so the reuse costs no download.
- A tab overrides a section **one field at a time** (`mergeSection`): overriding only `transformFirstMessage` — MOSS Image adds a `// canvas` section because the caption is written for a size the chat cannot otherwise see — keeps the shared prompt and the shared `extractText`.
- **The chat is unmounted far more often than it looks.** `GridLeft` renders nothing for a tab that is not the current one, so selecting another tab — which is what the user does to look a value up — destroys the chat outright, and picking the other section destroys that section's component. The dialog itself is stored per `[tab, section]` by `useOpenAIChat`, and so are the two things that make coming back a continuation rather than a restart: the question typed but not sent (`db.chatDrafts`, one row per section) and the section the tab was left in (`db.chatSections`, so the user does not land in the generation dialog looking at the draft of the other one). A draft is written once the field settles and once more when the section unmounts — the switch away *is* the unmount — and nothing is written until the stored draft has been read, because an empty field before that means "not typed yet" rather than "the user deleted it". Sending takes the draft away.
- A prompt field is not necessarily a string — `DoublePromptInput` stores `{ text, duplicate }` — so the shared editing transform reads it through [`promptTextOf`](src/utils/promptField.ts). Writing back needs no such care: the control converts a plain string written into its field on the spot.

### Chat history — the dialogs a chat gives up — IMPORTANT

CLEAR is destructive and the model cannot be asked back, so clearing files the dialog away first, and the **History** button of that tab and section lists what was filed. Taking a row is the operation the menu exists for, and it is never a loss: the dialog on screen goes into the list in the row's place, and the row is taken out of the list — so reaching into the archive can never push a dialog out of it, and the list cannot grow by swapping.

- Stored in `db.chatHistory`, scoped `[tab+mode+timestamp]` — the compound index is the whole access pattern (a section's dialogs newest-first, and the same range from the other end to trim). Rows carry `preview` (the opening of the dialog, from the first user message with `extractText` applied) so drawing a menu never parses a conversation whose media parts run to megabytes.
- The limit is the `chat_history_limit` setting (default 10, `SettingNumber` in the settings accordion). Zero is history switched off, and the next trim empties what had been kept.
- **An empty chat files nothing.** An empty entry would cost a real dialog its place in a list the user keeps short on purpose — and CLEAR is not even rendered when there is nothing to clear.
- Deleting a row asks; taking one does not.

### Chat Auto-Scroll — IMPORTANT

Auto-scroll must scroll **only the chat's message list container** (the `Box` with `maxHeight: 500, overflowY: 'auto'` in `ChatSection`), never the whole page:

- Use `container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' })` — **never `scrollIntoView()`**, which can drag the entire page along with the chat (the indicator initially used it and had to be redone).
- Scroll triggers: new messages, generation completion, and the appearance of the CONNECTING/THINKING indicators (covers e.g. "Regenerate", where the message count does not change and the messages effect alone would not fire).
- Each trigger scrolls **once** (smooth, non-blocking) — it must not re-fire on every render or fight the user's manual scrolling.

### Media Part Format — IMPORTANT

The provider does **NOT** accept OpenAI's `video_url` content type (returns `400 unsupported content[].type: 'video_url'`). Videos must be sent as:

```json
{ "type": "input_video", "input_video": { "data": "data:video/mp4;base64,..." } }
```

Images use the standard format: `{ "type": "image_url", "image_url": { "url": "data:image/jpeg;base64,..." } }`.

### First Message Transform

- [`useMiniMaxH3FirstMessageTransform`](src/hooks/useMiniMaxH3FirstMessageTransform.ts) is the one first-message transform of every H3 chat (T2V, I2V, R2V, H3 Audio). It takes the tab's `mediaFields` and an `h3AssetFieldsType` descriptor naming the field that holds each kind of reference, and both are module-level constants of the tab — the same array goes to `ChatComponent`, which is what keeps a label and a thumbnail from drifting apart. It writes `length=N` (omitted when the length is 0, which is the tab's still-image mode), `aspect=A:B` (left out on a tab with no shape to state — the audio run renders a 32×32 placeholder), then the `// mapping:` lines — only when counting attachments would not give a label its number — then `description=...`.
- [`useMiniMaxH3ImageFirstMessageTransform`](src/hooks/useMiniMaxH3ImageFirstMessageTransform.ts) (H3 Image): `aspect=A:B` from the resolution selector, then `description=...` — the caption is composed for the canvas it will be rendered on.
- [`useMiniMaxH3ImageEditFirstMessageTransform`](src/hooks/useMiniMaxH3ImageEditFirstMessageTransform.ts) (H3 Image Edit): `edited_image=Picture 1` and `reference_images=Picture 2, ...` for the rows of the `images` array, then `description=...`. The numbering mirrors `ChatComponent`'s attachment filter (`skip_chat` and empty rows dropped) so a label names the thumbnail the model was actually given. With the custom-aspect toggle on, an `aspect=A:B` line says which canvas the result will be rendered on instead of the edited picture's.
- [`useDrama3FirstMessageTransform`](src/hooks/useDrama3FirstMessageTransform.ts) (Drama3 TTS): `speakers=Anna = <|speaker:0|>, Bob = <|speaker:1|>`, then `description=...`. The line is the cast list the model needs to write the `<|speaker:N|>` tags itself, and the only place a character name ever reaches it — the script it answers with holds tags, never names. Built from the same `drama3Cast` the generation handler reads, so the names, the `voices.voiceN` slots and the tags cannot drift apart.

### The `// mapping:` section — the labels are the run’s, not the chat’s — IMPORTANT

A caption cites its assets as `<Picture N>`, `<Video N>`, `<Audio N>`, so those numbers have to be right in every section the model writes. The chat attaches exactly the assets that own a label, in the order the run presents them, which makes the answer countable: the N-th image of the message is `<Picture N>`. [`buildH3AssetMapping`](src/components/chat/h3Assets.ts) is spent on the cases counting gets wrong, and when counting is right it says nothing at all — no section.

```
length=8
aspect=16:9
// mapping:
// <Audio 1> = in the soundtrack of <Video 1>
// <Audio 2> = audio file 1 of the description
description=...
```

What earns a line:

- **the sound a video carries** — the run presents it just before its video, on the same counter as the standalone files, so a caption calling the user's voice sample `<Audio 1>` when two soundtracks already took 1 and 2 cites the wrong file;
- **a file the run wires but the message does not carry** — hidden from the chat with `skip_chat`, or a modality the provider was not told it takes. Its line says what it is (`audio file 1 of the description`, `from the description alone`), and every label behind it is listed as well, because its number has moved off its attachment;
- **what a keyframe is** — no order tells which end of the video a picture anchors, so `<Picture 2> = the last frame of the video` is stated wherever it sits.

Two shapes of the section are load-bearing, and both are about a model reusing the wording of the message it is answering:

- **The lines are `//` comments** — the marker this app already uses for the state of a form that travels with a prompt and never belongs to the answer (`buildStructuredPrompt`, and `prompts/editing.ts` saying so of the `// current` lines).
- **A right-hand side is never a statement about the message.** `the 1st image of this message` landed in the caption's source slot ("referenced from the 1st image, `<Picture 1>`, and `<Picture 2>`"); `not in this message` landed in the same slot ("the woman defined from the description (not in this message)"); and where nothing was offered at all the model invented an "image 4". A location (`in image 2`) or a role (`the last frame of the video`) has no such slot to fall into.

Reference mods appear nowhere in this: they own no label, so they are neither attached nor declared. What a mod lends the caption is a `<Subject N>`, and the prompts define one with the same shape of line whether or not anything cites it — `<Subject 1> is the young woman in <Picture 1>, <Picture 2>`, or `<Subject 1> is a young woman with brown hair past her shoulders` — because a definition line whose source slot is left empty gets filled with whatever phrase is nearest.

The numbering itself is the conditioning node's, and reading it off the ComfyUI source is the only honest way to state it (`nodes_minimax_h3.py`, `MiniMaxH3ReferenceToVideo.execute`): pictures, then videos, then standalone audio, each kind numbered from 1 in that order. A reference mod reaches the run through `MiniMaxH3RefModApply`, as latents appended after the prompt has been tokenized, so it never enters the presentation — citing it would write a label with nothing behind it and steal the number the first real asset needs. (The pack's `MiniMaxH3RefModTextEncode` does present mods as numbered assets, but it tokenizes the prompt with the mods alone and cannot carry `ref_images` alongside, so it is not this app's path.) A row that only anchors is handed to the sampler and never enters the presentation either: no label, and `resolveAttachments` does not attach it, so it shifts no number.

Tests: [`h3Assets.test.ts`](src/components/chat/h3Assets.test.ts) pins each of these against the rules above.

### One answer, several fields — IMPORTANT

Some models take more than one text: YuE2 wants a style and its lyrics, ACE Music Flash a caption and its lyrics. The chat has one answer and one place to write it, so the answer is a **structured prompt** — `// section` headers with the content starting on the next line — written by the model verbatim and split by the tab, never by the chat:

- The model is told to answer with nothing but the sections (see `yue2.ts`, `aceMusicFlash.ts`); the same `// name` format is used in the other direction, when a mode sends the current field values to the model as its first message — [`buildStructuredPrompt`](src/utils/structuredPrompt.ts) assembles it, [`parseStructuredPrompt`](src/utils/structuredPrompt.ts) reads it back, and the section's `extractText` recovers the user's own words from it when a dialog is re-opened through "edit message" or listed in the history menu.
- The chat writes the answer into one **transient** form field (`promptFieldName`, `prompt` by default), which no control of the tab owns. [`useStructuredPromptReceiver`](src/hooks/useStructuredPromptReceiver.ts) watches that field, writes each section into the field it names, then clears and unregisters the transient one — a `prompt` left behind would show up in every other tab's "send to" menu. The tab's `// section` → form field mapping is a module-level constant, because its identity is an effect dependency.
- A section the answer did not include leaves its field untouched (`pickSection` returns `undefined`), which is how an editing answer that omits the optional `// ABC` keeps the field's own value. Section names match ignoring case, since a model that capitalises a header is one letter away from silently filling nothing.

The tab is what knows which fields exist, so the section names of the two music chats are not the same (`// style` there, `// caption` here); only the format is shared.

### System Prompts (minimaxH3*)

- Plain text, no markdown. Dialogue (spoken content) is wrapped in `<d>[English] ...</d>` tags — ComfyUI's tokenizer now supports these correctly, so they no longer cause the short-sound audio artifact. Sung content stays in English double quotes `"[English] ..."`. `<scenetrans>` / `<|cutoff|>` (with pipes) mark dialogue crossing a cut or truncated by the video end. The tokenizer also defines `<|lyrics_start|>`/`<|lyrics_end|>` and `<|caption_start|>`/`<|caption_end|>` tokens (likely for sung lyrics and on-screen captions), intentionally not used in the prompts yet.
- T2V: three inline blocks — `integrated_multimodal_description: ...`, `overall_soundscape: ...`, `non_diegetic_music: ...`.
- I2V: a picture-instruction line, then the same three blocks.
- R2V (full-reference mode): six sections, each with a header on its own line — `subject_definitions`, `summary`, `retention_analysis`, `detailed_description`, `overall_soundscape`, `non_diegetic_music`. The reference labels it may write are exactly the ones the first message lists (see the `// mapping:` section above); the prompt says that and nothing about numbering, attachment order or provenance, because every such explanation is a rule the model has to compute while it writes. The output still enumerates assets fully (`<Picture 1>, <Picture 2>, ...`) — never ranges like "Pictures 1 to 4".
- H3 Image and H3 Image Edit (`minimaxH3Image.ts`, `minimaxH3ImageEdit.ts`): still-image caption prompts — picture prompts, not video ones, so no soundscape blocks and no dialogue tags. The caption and source-grounding rules are the model vendor's own wording; only the framing around them is the chat's: the first message carries `aspect=` or names the attached pictures, and the answer is one plain paragraph written straight into the prompt field.

### Chat system prompts are lazy chunks — IMPORTANT

Every module in [`src/components/chat/prompts/`](src/components/chat/prompts/) is a big template-text file (~2–29 KB each). They are **never imported statically** — each must be loaded via `import()` so Vite/Rollup splits it into its own chunk and the main bundle stays lean.

Splitting the file off is only half of it: `WorkflowTabs` renders **every** tab's content at startup (inactive tabs are hidden, not unmounted), so a chat that resolves its prompt on mount downloads that prompt the moment the app opens, and the chunk boundary buys nothing. Resolution is therefore deferred to the moment the prompt gets spent — `useOpenAIChat.sendMessage`, right before the request is built.

- In the consuming component, define a **stable module-level loader constant** (stable identity matters: the memo is keyed by the loader's identity, so an inline arrow re-imports on every generation):
  ```tsx
  const animaSystemPrompt = () =>
      import('../../chat/prompts/anima').then((m) => m.animaSystemPrompt);

  <ChatComponent systemPrompt={animaSystemPrompt} />
  ```
- `ChatComponent.systemPrompt` and `chatSectionType.systemPrompt` accept `lazyPromptType` (`string | (() => Promise<string>)`) from [`src/utils/lazyPrompt.ts`](src/utils/lazyPrompt.ts). `resolveLazyPrompt` there does the importing and **memoizes the resolved text per loader**, so a second generation — on any tab, after any remount — never goes through the loader again. A rejection is dropped from the cache rather than kept, so one failed chunk fetch (the app offline, or a stale index naming hashed chunks a redeploy removed) does not poison the loader for the session.
- The system prompt is **never part of `messages`**: `sendMessage` composes it into the request only. The chat state, and the `db.chatLogs` record it persists, stay free of a prompt that can run to tens of kilobytes; switching section, or replacing a generation prompt, needs no rewrite of the stored conversation; and a system message a log picked up from an older build is stripped and replaced by the live one at send time.
- A chat with its own editing section (YuE2, ACE Music Flash) puts a loader in `editing` too; only the section the user sends from is imported. The shared editing prompt is `prompts/editing.ts`, resolved beside the generation one.
- One-shot LLM calls outside `ChatComponent` (e.g. `convertWithLLM` in `MossLayoutEditor`) `await import()` the prompt inline at the call site.
- When adding a new prompt module, follow the same pattern — a static `import { … } from '…/prompts/…'` anywhere regrows the main chunk.

---

## Creating a New Tab

### Step 1: Create the ComfyUI API JSON file

Create `public/api/<apiFile>` with the ComfyUI workflow in JSON format.

**Structure:**

```json
{
  "NODE_ID": {
    "inputs": {
      "field_name": "value_or_reference",
      "another_field": ["PREV_NODE_ID", 0]
    },
    "class_type": "NodeClassName",
    "_meta": {
      "title": "Human Readable Name"
    }
  }
}
```

**Key conventions:**
- Node IDs are string numbers (e.g. `"1"`, `"8"`, `"44"`)
- References to previous node outputs use `["NODE_ID", 0]` format
- `class_type` must match a valid ComfyUI custom node class
- `_meta.title` is for displaying the control name in the UI during inference

### Step 2: Create the React component

Create `src/components/tabs/<TabName>.tsx`.

**Component structure:**

```tsx
import { WFTab } from '../WFTab';
import { Layout, GridLeft, GridRight, GridBottom } from '../controls/Layout';
import { GenerateButton } from '../controls/GenerateButton';

const Content = () => {
    return (
        <Layout>
            <GridLeft>
                <PromptInput name='prompt' />
                <WidthHeight defaultWidth={848} defaultHeight={480} />
                <SliderInput name='steps' defaultValue={30} min={1} max={50} />
                <ModelSelectAutocomplete name='model' type='hunyuan' sx={{ mb: 2 }} />
                <SeedInput name='seed' defaultValue={1024} />
                <LoraInput name='lora' type='hunyuan' />
                <AdvancedSettings>
                    <SamplerSelectInput name='sampler' />
                    <SchedulerSelectInput name='scheduler' />
                </AdvancedSettings>
            </GridLeft>
            <GridRight>
                <ImageResult />
            </GridRight>
            <GridBottom>
                <GenerateButton />
            </GridBottom>
        </Layout>
    );
};

export const TabNameTab = (
    <WFTab
        label='Display Label'
        value='configKey'
        group='GROUP'
        receivers={[{ name: 'image', acceptedTypes: ['images'] }]}  // optional
        content={<Content />}
    />
);
```

### Step 3: Add config.json entry

Add a new entry to `public/conf/config.json` under `"tabs"`:

```json
"ConfigKey": {
    "api": "api/<apiFile>",
    "controls": {
        "prompt": {
            "id": "8",
            "field": "text"
        },
        "model": {
            "id": "handle",
            "node_id": "13",
            "field": "unet_name"
        },
        "sampler": {
            "id": "handle",
            "sampler_id": "108"
        },
        "width": {
            "id": "14",
            "field": "width"
        },
        "height": {
            "id": "14",
            "field": "height"
        },
        "seed": {
            "id": "19",
            "field": "value"
        },
        "steps": {
            "id": "12",
            "field": "steps"
        }
    },
    "handler_options": {
        "lora_params": {
            "lora_input_name": "model",
            "api_input_name": "model",
            "output_node_ids": ["6"],
            "output_idx": 0,
            "class_name": "HunyuanVideoLoraLoader",
            "strength_field_name": "strength",
            "name_field_name": "lora_name"
        }
    },
    "result": [
        { "id": "16", "type": "gifs" },
        { "id": "20", "type": "images" }
    ],
    "defaults": {
        "model": "path/to/model.safetensors",
        "width": 848,
        "height": 480
    }
}
```

**controls field conventions:**
- `"id": "handle"` — special value for dynamic controls (LoRA, etc.) — handled by custom handlers
- `"id": "skip"` — control is disabled/skipped
- `"id": "NODE_ID"` — maps to a specific node in the API JSON
- `"field"` — the input field name on that node
- Arbitrary extra fields (e.g. `node_id`, `sampler_id`, `set_field`) — passed to handler via `control` object for node references

**result field:**
- Array of `{ id: string, type: string }` objects
- `type` values: `"images"`, `"audio"`, `"gifs"` (usually for videos, not just GIFs), `"text"` (a `PreviewAny` node, shown by `TextResultPanel`)
- `id` is the node ID in the API JSON that produces the result

**defaults section:**
- Key-value pairs for default parameter values
- Stored in `config.local.json.example` for project defaults

### Step 4: Register in App.tsx

Add the import and tab registration in `src/App.tsx`:

```tsx
import { NewTabTab } from './components/tabs/NewTab';

<WorkflowTabs>
    {NewTabTab}
</WorkflowTabs>
```

**Placement rules:**
- T2I, I2V, T2V, Audio, Upscale tabs grouped together
- Alphabetical order within groups

### Step 5: (Optional) Add defaults to config.local.json.example

```json
{
    "tabs": {
        "ConfigKey": {
            "defaults": {
                "model": "path/to/default_model.safetensors",
                "guidance": 7.5,
                "width": 1024,
                "height": 1024
            }
        }
    }
}
```

### Standard Tab Layout

```
┌─────────────────────────────────────────────┐
│  GridLeft (controls)    │  GridRight (result)│
│  PromptInput            │  ImageResult       │
│  WidthHeight            │  (or VideoResult)  │
│  SliderInput (steps)    │                    │
│  ModelSelect            │                    │
│  AdvancedSettings       │                    │
│  SeedInput              │                    │
│  LoraInput              │                    │
├─────────────────────────┤                    │
│  GridBottom: GenerateButton                   │
└─────────────────────────┘                    │
```

---

## Dynamic Workflow Modification

### Graph Types — the workflow is typed, never `any`

The workflow graph is typed in [`src/api/graph.ts`](src/api/graph.ts):

```typescript
type NodeId = string;                       // "12" or a prefixed id from insertGraph, "12:main"
type NodeRef = [NodeId, number];           // a link to another node's output
type InputValue = string | number | boolean | null | NodeRef | Array<...>;
interface WorkflowNode { inputs: Record<string, InputValue>; class_type?: string; _meta?: NodeMeta }
type Workflow = Record<NodeId, WorkflowNode>;
```

- **Handlers type `api` as `Workflow`** — the registration pipeline enforces it: `handlerType` and `useRegisterHandler` in `TabContext.tsx` declare `(api: Workflow, value, control)`, and `GenerateButton` passes `params.prompt: Workflow` (a `cloneDeep` of the fetched API JSON, via `useGet<Workflow>`). Never write `api: any` in a handler.
- **`InputValue` includes `null`** — handlers clear connections with `null`.
- **Reading references:** an input is an `InputValue`, so to index a ref you must cast: `(api[id].inputs.images as NodeRef)[0]` — or use the `isNodeRef()` type guard. The same applies to arithmetic on inputs: `(api[id].inputs.frame_rate as number) * value`.
- Node IDs are **strings** (may be composite, e.g. `12:main`); `getFreeNodeId` returns a `number` — append `'' + idx` when building IDs. Indexing `Workflow` with a number is fine.
- `s.tab.api` in Redux (`tab.ts`) stores the last sent prompt as a `Workflow` (`setApi`).

### insertGraph — Inserting node groups at runtime

`insertGraph` is the primary utility for inserting groups of nodes into the workflow dynamically. Located in [`src/api/utils.ts`](src/api/utils.ts).

**Signature:**

```typescript
insertGraph(api: Workflow, graph: Workflow): string
```

**How it works:**

1. Allocates a free node ID using `getFreeNodeId(api)`
2. Prefixes all node keys in the graph with the allocated ID (graph keys use `:` placeholder, e.g. `':main'` → `'157:main'`)
3. Rewrites internal references (links starting with `:`) to use the actual prefixed IDs
4. Returns the base ID for constructing full node IDs

**Example:**

```tsx
import { getFreeNodeId, insertGraph } from '../../../api/utils';

const handler = useEventCallback((api: Workflow, value: any, control: controlType) => {
    if (!value || !value.length || !control.reference_node_id) {
        return;
    }

    // Define a sub-graph with placeholder IDs (must use : prefix)
    const referenceGraph = {
        ':reference': {
            inputs: {},
            class_type: 'ReferenceMultiLatent',
            _meta: { title: 'Reference Multi Latent' },
        },
    };

    // Insert the graph — returns base ID, e.g. "157"
    const refBaseID = insertGraph(api, referenceGraph);
    const refNodeID = refBaseID + ':reference';

    // Connect reference images from array to LoadImage nodes, then wire each
    // one into a numbered slot of the reference node
    value.forEach((v, idx) => {
        if (!v.enabled) return;
        const imageNodeID = getFreeNodeId(api) + '';
        api[imageNodeID] = {
            inputs: { image: v.image },
            class_type: 'LoadImage',
            _meta: { title: 'Load Image' },
        };
        api[refNodeID].inputs['images.image_' + (idx + 1)] = [imageNodeID, 0];
    });
});
```

**Key rules:**
- Prefer using `insertGraph` if you need to insert more than one node
- Graph node keys must use `:` prefix (e.g. `':node'`, `':loader'`)
- Internal links between graph nodes use `[':key', 0]` format — `insertGraph` auto-resolves these
- External references (not starting with `:`) are preserved unchanged
- Use `getFreeNodeId(api)` for standalone single-node insertion outside `insertGraph`
- CRITICAL: **Never hardcode node IDs** — pass them via config.json control fields or extract from `control` object. There should NOT BE A SINGLE HARDCODED ID in ts/tsx code. The only exception is `insertGraph` where you provide free-form colon-prefixed suffixes.
- NEVER look up nodes by their names, classes, etc. IT'S FRAGILE. If you need a specific node, pass its ID from config.json.
- NEVER do `git checkout`, the changes are often too massive and you will revert a lot of useful code in the process. You can see diffs and revert parts of the code manually.

### Dynamic handler example

```tsx
import { useEventCallback } from '@mui/material';
import { useRegisterHandler } from '../contexts/TabContext';
import { controlType } from '../../../redux/config';
import { insertGraph } from '../../../api/utils';

const ReferenceImages = ({ name }: { name: string }) => {
    const handler = useEventCallback(
        (api: Workflow, value: any, control: controlType) => {
            // Node IDs come from config.json — never search by class_type
            if (!control.reference_node_id) return;
            
            api[control.reference_node_id].inputs.my_field = value;
        },
    );
    useRegisterHandler({ name, handler });
    // ...
};
```

The `control` object contains extra fields from config.json (e.g., `reference_node_id`, `sampler_id`).

### Handler lifecycle

**Handlers are called only once — right before generation.** Each generation starts from a clean slate: the workflow is reloaded fresh from the API JSON file. Modified workflows are not cached or persisted between generations.

This means:
- Handlers must fully set up the workflow each time they are called
- Inserted nodes (via `insertGraph` or `getFreeNodeId`) are added to the current workflow copy and sent to ComfyUI with the prompt
- Any conditional logic (e.g. inserting/removing nodes based on parameter values) must handle the full state change in a single call — there is no incremental update
- If a node should not exist (e.g. switching from base to dev model), the handler must explicitly remove it from the current `api` object
- **Do NOT delete nodes for disabled toggles** — if a toggle-controlled node is only inserted when `value === true`, just return early when `value === false`. The graph is reloaded fresh from the API JSON on each generation, so no leftover nodes exist
- **A node a handler deletes must leave nothing reachable pointing at it** — `applyPromptUpsample` drops the text-preview node so a stale caption cannot linger under the result, `applyBypass` drops the node it routes around, `applyMiniMaxH3CustomResolution` drops the `ResolutionSelector` it replaces. If the workflow routes another node's input *through* one of those (a preview wedged between a switch and the node that consumes the switch's output), the toggle leaves a reference to a deleted id and ComfyUI answers `Exception when validating inner node`. Wire consumers to the real source node and let the preview tap it as a side branch. `config.test.ts` runs every control that names a node it removes (`preview_node_id`, `bypass_node_id`, `resolution_node_id`) over its own workflow and asserts that nothing still points at it.
- **A workflow may ship with a hole in it on purpose** — an input naming a node id the file never defines, because a handler creates that node when the run is assembled. Until then the node holding that reference has no path back from any output, and validation never looks at it: ComfyUI starts at the output nodes and walks upstream (`validate_prompt` → `validate_inputs` per output, recursing into what each input references), so unreachable nodes are neither validated nor executed. Do not read such a reference as dead debris and delete its holder: in [minimax_h3_i2v.json](public/api/minimax_h3_i2v.json) the `ImageScale` pair `138`/`139` is unreferenced in the file, but the tab's `first_frame`/`last_frame` controls name it as their `scale_node_id`, and `ImageFrameInput` creates the `LoadImage` nodes `98`/`99` it scales only once a frame is uploaded. What *is* a bug is such a hole on a node that stays reachable whatever the user picks — the run then reaches the server with a reference to a node that exists nowhere.

### Handler execution order — IMPORTANT

`GenerateButton` runs the controls in the order `Object.keys(controls).sort((a,b) => order(controls[a]) - order(controls[b]))`, so a handler's config `order` decides when it sees the (already mutated) workflow:

- direct node-id controls run first (order `0`), `id: "handle"` defaults to `100`, an explicit `order` (e.g. `audio_refine: 150`) runs after all of them;
- the sort is stable, so for equal `order` the config.json **key order** decides — put a control after the controls it depends on;
- async handlers are awaited inside the loop, so a rewiring done by an earlier control is visible to later ones.

Give a handler an explicit `order` when it must read values another handler has already written into the graph (e.g. reading `VAEDecode.inputs.samples` after `latent_upscale` has rewired it).

### Derive conditioning from the sampler that produced the latent — IMPORTANT

When a handler inserts a **post-processing / refinement** node (H3 audio refiner, any extra sampler pass) it must take the latent AND the conditioning from the **same producing sampler**, never from the static base ids:

- read the final latent from what currently feeds the decode: `api[video_vae_decode].inputs.samples`;
- resolve conditioning through that sampler: `sampler.inputs.guider` → `guider.inputs.conditioning` (see `conditioningOfSampler` in [`MiniMaxH3AudioRefinerHandler.ts`](src/components/controls/MiniMaxH3AudioRefinerHandler.ts)).

Why: with latent upscale active, the second sampler gets its own `BasicGuider` whose conditioning is built at the **upscaled** resolution (a duplicated `MiniMaxH3ImageToVideo`/`MiniMaxH3ReferenceToVideo`), while the base `105:16` conditioning is at the base resolution — feeding it to a node that consumes the upscaled latent produces a **tensor size mismatch** (observed on I2V). Reading through the sampler's own guider chain also picks up RefMod-applied conditioning (rewired by `refmods`, which runs earlier) and the PDD/upscale model swaps.

Corollary for the model chain: insert accelerator LoRAs at the node's **consumers** (`turbo_model_node_ids`, e.g. `137`), not into the node's own input (`136`), so downstream branches can tap that node's output without them.

### RefMods ride the native H3 reference path — P-H3 image included — IMPORTANT

`useMiniMaxH3RefModHandler` inserts `MiniMaxH3RefModsLoader` → `MiniMaxH3RefModApply` and rewires the consumer's `conditioning`; it never touches the model, the VAE or the latent, so it applies to any H3 conditioning — the video tabs and the P-H3 image tabs alike (`cond_node_id`/`cond_consumer_node_id` are `26`/`7` in [p-h3_t2i.json](public/api/p-h3_t2i.json), `30`/`8` in [p-h3_i2i.json](public/api/p-h3_i2i.json)).

Both sides speak one shape: core's `PH3ImageConditioning` puts its edit references in through `conditioning_set_values(cond, {"minimax_refs": …})` as `{"kind": "image", "latent_h", "latent_w", "latent"}` dicts, `MiniMaxH3RefModApply` appends to that same key with the blocks its `H3RefMod.ref_block()` builds, and `comfy/model_base.py` (`extra_conds`) folds `minimax_refs` into `minimax_payload["refs"]` for every `MiniMaxH3` model.

A mod extracted by the RefMod Manager with the H3 **video** VAE therefore still fits an image run: `PH3ImageVAE` is `MiniMaxH3VideoVAE` with a single-frame decoder (`comfy/ldm/minimax/vae.py`), so the encoder — the only half extraction uses — and the 24-channel latent space are shared. There is no image-specific extraction path, and none is needed.

Wiring a new tab is two config ids: `cond_node_id` (the conditioning node) and `cond_consumer_node_id` (the node reading it — the apply node is inserted only when that consumer's `conditioning` really points at the conditioning node, so a stale id silently drops every mod). `config.test.ts` asserts the pair for every tab that declares a `refmods` control.

### H3 Image Edit sizes the canvas, never the pictures — IMPORTANT

[`applyH3IImages`](src/components/controls/H3IImagesHandler.ts) wires every uploaded picture of the H3 Image Edit array into `MiniMaxH3ImageConditioning` as a bare `LoadImage` (`images.image_0` is the edited one, the rest references), so the conditioning anchors the pixels the user uploaded. The tab's megapixel slider is not a resize of them: the `ResizeImageMaskNode` pair and the `GetImageSize` of [h3i_i2i.json](public/api/h3i_i2i.json) exist only to measure the canvas — their size is what feeds conditioning `width`/`height`, and the align node is what keeps that size a multiple of 32.

`applyH3ICustomAspect` (control `custom_aspect`) replaces those two inputs with the outputs of a `ResolutionSelector` it inserts, and drops the measuring chain, which by then has no consumer left. The slider value feeds both paths: it is a direct control on the resize node, and the handler reads the same form field for the selector — one control, one value, whichever node ends up deciding the size. The aspect list is mounted only while the toggle is on, and the chat is told (`aspect=A:B` in the first message) because the edited picture no longer decides the shape the description is composed for.

### Ideogram 4.6 Edit — the picture order is the contract — IMPORTANT

[Ideogram46Edit.tsx](src/components/tabs/i2i/Ideogram46Edit.tsx) ([ideogram_4_6_edit.json](public/api/ideogram_4_6_edit.json)) is the image-edit tab built for a chain of edits: each result is sent back into the same tab (`sendTargetTab` is the tab itself) and the model is expected to change only what the request asks for. That send-back **replaces the first row** of the array (`receiverPlacement='replace-first'`) rather than joining the list — the result is the next iteration of the edited picture, and the references behind it are what the next pass still wants to see.

[`applyIdeogramImages`](src/components/controls/IdeogramImagesHandler.ts) wires the array: the first active row is the image being edited and stays on the workflow's own `LoadImage` (`55`), the rows after it are references, each loaded once and offered to both consumers. The two consumers number the **same** pictures from a different base — `ReferenceMultiLatent` takes `images.image0`, `images.image1`…, `Ideogram46MagicPrompt` takes `images.image1`, `images.image2`… — so row N lands in slot N of one and slot N+1 of the other, and each node's stale slots are cleared with its own pattern through [`clearNodeSlots`](src/api/utils.ts) (shared with `applyPH3Images`). A skipped row is dropped from the array rather than left as a hole, because the position is the name the edit request uses for a picture ("put the jacket from image 1 on the model from image 2"), which is what the caption under the array says.

The edited picture also decides the canvas: `GetImageSize` (`60`) and the snapback's `reference` both read the same `LoadImage`, and `ReferenceMultiLatent` runs on `keep resolution`. There is deliberately no width/height or megapixel control — the output comes back at the size of the first reference, which is what lets a result be fed in again unchanged.

Batching needs a node here where the T2I sibling needs none: its `EmptyFlux2LatentImage` takes a `batch_size` of its own, while this latent comes out of the reference path, which has no batch input. So [ideogram_4_6_edit.json](public/api/ideogram_4_6_edit.json) carries a `RepeatLatentBatch` (`92`) between `ReferenceMultiLatent` and the sampler — always present, `amount` 1 by default, driven by the tab's `batch_size` control, so a run of one sends the graph it sent before.

**A control that maps to a node and is hidden by a toggle must stay mounted.** `GenerateButton` refuses to send when `getValues(name)` is `undefined`, so unmounting a direct control leaves a tab that cannot generate after a restore that had the toggle off. The magic-rewrite and snapback parameter groups — which live under Advanced parameters together with the scheduler sliders, leaving the plain column the pictures, the prompt, the two toggles, steps and sampler — are therefore wrapped in a `Box` with `display: 'none'`, not conditionally rendered. A collapsed `AdvancedSettings` is safe on the same grounds: the MUI accordion keeps its children mounted, which is why P-H3 Edit can hold its `sampler` in there too.

### Ideogram 4.6 rewrites its prompt with the core switch, like the P-H3 upsampler

Ideogram's magic prompt is the same mechanism as the P-H3 prompt upsampler — the vendor calls it prompt upsampling too — so the tab reuses [`PromptUpsampleToggle` / `applyPromptUpsample`](src/components/controls/PromptUpsampleHandler.ts): the toggle writes a literal into the `ComfySwitchNode`'s `switch`, and because that node's inputs are lazy, the `Ideogram46MagicPrompt` node (which holds the Qwen3-VL LoRA) is simply never evaluated when the switch is off — nothing is removed from the graph. Off also deletes the `PreviewAny` (`52`) and drops its text result, so the accordion under the picture never echoes the user's own prompt back at them. [`UpsampledPromptPanel`](src/components/controls/UpsampledPromptPanel.tsx) shows the caption the rewrite produced and its button puts it into `prompt` while switching the rewrite off, so an already expanded caption is not expanded twice.

The rewrite has its own seed (`magic_seed`), separate from the sampler's, so a caption can be kept while the noise is re-rolled. `12` steps with `mu 1.25`, `std 2.25`, `alpha 0.25` are the model's only preset (`V4_6_TURBO_12`); the model runs without classifier-free guidance, so the tab offers no CFG.

### Ideogram 4.6 snapback is a bypass toggle, not a parameter floor

[`Ideogram46Snapback`](public/api/ideogram_4_6_edit.json) (`61`) restores the pixels an edit did not change from the reference, which is what keeps a long chain from drifting — but it also partly reverts an edit meant to change the whole image (a subtle restyle), so the tab switches it off with [`BypassToggle` / `applyBypass`](src/components/controls/BypassToggle.tsx): a generic control that takes one node out of the chain by pointing its consumer at the node feeding it (`bypass_node_id`, `consumer_node_id` + `consumer_field`, `source_node_id` [+ `source_output`]) and deletes the bypassed node. Off, `SaveImage` reads `VAEDecode` directly.

### MiniMax H3 video tabs take a custom canvas size — IMPORTANT

The MiniMax H3 **I2V**, **R2V** and **Ideogram 4.6** (T2I) tabs offer a hand-picked canvas instead of the aspect-list + megapixels pair. The `custom_resolution` control (`id: "handle"`, `order: 300` where the tab has later handlers) names the tab's `ResolutionSelector` in its `resolution_node_id` and is a toggle that mounts a `WidthHeight` (width/height sliders with the keep-area / keep-aspect / swap buttons and a step select) while on; the `aspect_ratio` and `megapixels` controls are hidden in that state (they keep their form values — `shouldUnregister` is off — so nothing downstream reads `undefined`). Sizes snap to a multiple of 32 — the H3 latent grid, and the `multiple` the ideogram selector rounds its own sizes to — by `snapH3Size` in [`MiniMaxH3CustomResolutionHandler.ts`](src/components/controls/MiniMaxH3CustomResolutionHandler.ts). The control takes `defaultWidth`/`defaultHeight` so a tab starts the hand-picked pair on the size its own aspect + megapixels defaults work out to: switching the toggle on must not move the canvas by itself.

`applyMiniMaxH3CustomResolution` does not insert a node — it **replaces** the `ResolutionSelector` (node `115`, named by the control's `resolution_node_id`): it walks every node's inputs, swaps each `["115", 0]`/`["115", 1]` reference for the literal snapped width/height, then deletes node 115. That covers the conditioning node's `width`/`height`, the I2V first/last-frame `ImageScale` nodes, and the pass-1 anchor `ImageScale` the `ref_videos` handler leaves pointing at the selector. The `order: 300` is deliberate — it runs **after** `latent_upscale` / `ref_videos` (order 100) and `reference_wiring` (200), which read or reference node 115, and nothing runs after it, so deleting the node is safe.

Each uploaded file (I2V first/last frame, R2V `ref_images`/`ref_videos` rows) gets a `UseResolutionButton` that shows the file's decoded size and, on click, switches the `custom_resolution` toggle on and sets the canvas width/height to it (snapped), confirming with a toast naming the applied size. The button renders as soon as the size is known — **independent of the toggle** — so it is discoverable before the user has enabled custom resolution; clicking is what turns it on. [`useFileResolution`](src/hooks/useFileResolution.ts) reads the bytes from the upload store (`lookupUpload`, falling back to `/api/view`) and decodes the natural size via an `<img>` / `<video>` element; audio rows get no button. On I2V the button goes through `FileUpload`'s `extraActions` slot, so it sits in the same row as the crop button; on R2V the rows use `ArrayInput` compact mode, so it lives in each row's controls dialog rather than inline. With the toggle on, the latent-upscale second pass derives its upscaled size from the custom canvas (`computeUpscaledPixelSizeFromCustom`) rather than the aspect + megapixels pair, and the first-message transform tells the chat the reduced `aspect=W:H` (`reduceAspect`) instead of the aspect label.

### H3 latent anchors (latent keyframes via masked AV latent) — IMPORTANT

The `latent` toggle next to `keyframe` on R2V references (`MiniMaxH3LatentAnchor.ts`) VAE-encodes an image/clip into the sampler's AV latent and freezes those slots with a nested `noise_mask` — unlike `MiniMaxH3AddGuide` (conditioning tokens re-injected every step), the sampler blends the anchor back every step, so the model never has to "understand" an end-clip it was not trained on.

A `ref_audio` row carries the same two toggles, and they do the same two things to the audio stream. `latent` splices the file (after its own trim) into the output audio latent and freezes that window — which is how a recording becomes the run's soundtrack one for one — and spends no video slot at all. `keyframe` hands the same file to `MiniMaxH3AddGuide`'s optional `audio` input at the frame index: the node's `image` and `audio` are independent sources, each needing only its own VAE, so a standalone file guides with its soundtrack alone, cropped by the node to whatever is left of the video.

H3 video VAE time chunking (the whole slot math): `clip_length=17`, `vae_ratio_t=4`, `token_drop=3` (dropped only once, at the very end of the whole encode). A full video of F = 17M+5 frames has T = 5M+2 slots; chunk i covers pixel frames `[17i, 17i+17)` ↔ slots `[5i, 5i+5)`; the trailing 5 frames get the trailing 2 slots (the `(1,4)` mini-cycle of `FRAME_PER_TOKEN`). Standalone clip encodes: **17m frames → 5m−3 slots, 17m+5 frames → 5m+2 slots**, so every region takes the `17m+5` shape: because `FRAME_PER_TOKEN` opens each chunk with a single-frame slot, the trailing `(1,4)` mini-cycle of a standalone encode is also the prefix of the next chunk, and the `5m+2` slots line up with the video latent **from any chunk boundary** — head, middle or tail. Nothing is padded in and nothing is cut off, so the length the trim slider picks is the length that gets frozen, and both seams of a bridge between two clips duplicate that same number of frames (the one value to give Video join). A region whose span reaches the last frame is `flush`: it is placed at the end and takes the **tail** of the reference row; any other region starts at the snapped chunk and takes the **head** of it. A **latent** anchor always starts on a 17-frame chunk boundary, because that splice is the one thing the grid binds; a row that only conditions the model sits at the frame it was asked for and is cut a rung shorter (see the trim bullet below). The audio stream has no chunk phase, so an audio window sits exactly where it was asked for, in slots of its own.

Latent/mask plumbing facts (all verified against this ComfyUI):

- AV latents are `NestedTensor((video [B,24,T,h,w], audio [B,32,2,T_a]))`. **Stock nodes do not handle NestedTensor samples**: `ReplaceVideoLatentFrames` (core, `nodes_latent.py`) reads `shape[2]` and slices `[:, :, i:j]` — it works only after splitting the streams. Use the core `LTXVSeparateAVLatent`/`LTXVConcatAVLatent` (their description explicitly says "any AV model, e.g. LTXV or MiniMax H3"); the Concat builds the **nested `noise_mask`** from the per-stream `noise_mask`s, which is what the sampler's nested-mask path consumes (`comfy/samplers.py:1297`).
- `SetLatentNoiseMask` never touches `samples`, so it is safe on AV latents — but the mask shape convention differs per stream because `reshape_mask` maps the MASK spatial axes onto the latent's **last two** dims: video (5D) → put time in the **batch axis** (one constant image per latent slot; equal-length trilinear is exact, constant spatial = exact at any latent size); audio (4D `[B,32,2,T_a]`) → put time in the mask **width** (one `2×T_a` image; `SolidMask` + `MaskComposite(subtract, x=a0)` cuts the window). A single mask on an AV latent applies to the video only; audio stays fully denoised unless masked explicitly.
- The audio stream **is** spliced, along its **last** axis: `LatentCut`/`LatentConcat` choose the axis by name, and on a 4D latent `t` maps to `ndim-3` (axis 1, the channel axis) while `x` maps to the last one — audio splices therefore pass `dim: 'x'`, video splices `dim: 't'`. The clip soundtrack is injected with core nodes (`TrimAudioDuration` grab → `EmptyAudio` silence pad → `TrimAudioDuration` to the window → `VAEEncodeAudio` → `LatentCut` to the window slots), see `buildAudioSpliceChain`. Assemble it as an ordered list of segments sliced out of the untouched stream: a window that starts at slot 0 has no gap in front of it, so a chain that cuts each gap off a *running prefix* keeps the whole stream ahead of that window and then drops both of them at the next cut.
- A frozen **zero** audio slot is not silence: the audio latent space is mean/std-normalized, so it decodes to a faint hum. A masked window has to carry real encoded audio — a window the mask freezes and the splice never fills is audible, which is how the dropped start window above shows up.
- The trim slider offers `0` first and then the `17m+5` ladder (`TRIM_MARKS`, `TRIM_NONE`, `snapTrim`). At `0` the row is not cut at all: the clip reaches the run whole, which is what a row used as a plain reference wants. A latent anchor of such a row freezes **the clip itself** — `wholeClipFitFrames` takes the clip's length, rounds it *down* to a rung and clamps it to the run. The clip's length is the one number the browser knows and the graph cannot ask for: the frozen length sizes the per-slot mask and the audio window, so it has to be a literal, and `ClipFrames` in the R2V row reads it off the file (`useFileSeconds` → `clipFramesOf` → `ref_videos.N.frames`). Rounding down is deliberate — duration metadata can overshoot the real frame count, and an overshoot is padded with a repeated frame, which a flush region freezes right at the seam. A row whose file the browser cannot decode (or whose metadata has not arrived yet) falls back to the one chunk it can always freeze. A value typed into the number box goes through `snapTrim(frames, latent)` before it reaches the form, so the number on the slider is the number of frames cut, and the number the row holds. Which way it rounds belongs to the mechanism: a latent anchor takes the rung at or above the ask (`anchorFitFrames`), because that is the region it freezes, while a row that only conditions the model takes the rung at or below it (`referenceFitFrames`). Both of the nodes that consume such a row crop the clip down to the grid themselves and say nothing — `MiniMaxH3AddGuide` runs `while guide_frames % 17 != 5: guide_frames -= 1` over the batch it is handed, and `MiniMaxH3ReferenceToVideo` does the same to every `ref_videos` entry after capping it at the video's own length — so the frames above that rung are never the model's whichever way the row is cut, and cutting up would only pay to encode frames that are then thrown away. Both directions walk the same ladder, so flipping the row's `latent` toggle never leaves a stored value off it.
- A row with `no_audio` freezes **video only**: its region carries `audio: null`, so no window is masked in the audio stream and no soundtrack is spliced. This is not just a saving — it is what makes a run whose video is frozen end to end a job: the model still has the whole soundtrack to write, which is how a silent clip gets its sound.
- An audio row spends no video slot at all: its region carries `slotLen: 0`, which is what makes the fit chain, the replace chain and the video mask skip it, and its window is `[round(position·5/3), +ceil(seconds·40))` clamped to the end of the stream — an untrimmed row runs to the end. Its audio is grabbed from the **head** of the row's own cut, because `applyReferenceAudios` has already picked the stretch (and its `last` picked the end of the file); `anchorAudioLayoutFor` reports the window in frames for the row's hint.
- The reference row is cut by `applyReferenceVideos` to the same rung the plan works from — `anchorFitFrames(trim)` when the row switched `latent` on, `referenceFitFrames(trim)` otherwise — which is both the length the fit chain asks for and the length the region freezes (or the clip the guide is fed). When the uploaded clip is shorter than that, the fit chain repeats the first or last frame to fill the gap and those repeats are frozen along with everything else — at the front of a flush region that reads as a held frame plus a hole of silence exactly where the generated middle meets the anchor.
- A layout that cannot work stops the generation instead of rendering it: `assertAnchorPlan` runs before any node is inserted and throws a [`GenerationError`](src/api/errors.ts) — a key under `errors.` plus its params — which `GenerateButton` shows as its own translated sentence rather than the generic handler-failure toast. Two anchors that snap onto the same slots, or anchors that leave no free slot between them, would otherwise silently let the later replacement win over the earlier one.
- **The budget the layout check spends is the latent, so only `latent` rows spend it.** A guide-only row (the `keyframe` toggle without `latent`) is planned in the same pass, but the grid belongs to the splice and not to the model: `MiniMaxH3AddGuide` anchors a clip at `FRAME_RESCALE · frame_idx` on the shared time axis for **any** whole frame index, so such a row keeps the position it was asked for — pushed back only by what still has to fit, since a clip the node cannot fit inside the video raises instead of cropping — and is cut to the rung *below* its trim. A row with both toggles stays on the anchor's grid and takes the anchor's rung, because the conditioning rows and the frozen region have to be the same frames at the same place. Guides therefore overlap each other and a latent anchor freely, and a guide may cover every frame of the clip: that is the ordinary shape of an IC LoRA that edits a clip through its guide, where the guide *is* the source video or a blockout of it. `anchorPlanProblem` counts the regions whose row switched `latent` on (`TAnchorRegion.latent`, set from `TAnchorEntry.latent`), and `applyPass1LatentAnchors` splices exactly those regions.
- **The two streams are two budgets, so `anchorPlanProblem` checks them apart.** On the video side a region starting where the previous one stops leaves no slot to generate, so touching is refused; on the audio side that is the layout the user wants — one soundtrack handing over to the next — so only a real overlap is. Running out of one stream is not a refusal by itself: a video frozen end to end still leaves the model a whole soundtrack to write, and an audio stream frozen end to end still leaves it the picture to render. `anchor_no_room` fires only when both are frozen at once — which is what a full-run anchor carrying its own sound does, and what the same row with `no_audio` avoids.
- `MinimaxH3LatentUpscaler3D` **discards `noise_mask`** (outputs only `samples`) and `denoised_output` (sampler output index 1) carries no mask either — the upscale pass must **re-apply** anchors and masks on the upscaled latent (same slot indexes: the upscaler keeps T; re-encode clips at the static upscaled pixel size via `computeUpscaledPixelSize`).
- Masking is H3-native in core: the `MiniMaxH3` model class pools the mask to the DiT token grid, turns masked tokens into cond-timestep tokens (`VISUAL_COND_TIMESTEP=0.999` noise aug) and re-blends `latent_image` every step; the Spectrum node handles `denoise_mask` natively too.

### An anchored row stops being a reference — IMPORTANT

A reference row on R2V — a `ref_images`, `ref_videos` or `ref_audio` one — that has `keyframe` or `latent` on already reaches the model: the guide is handed to `MiniMaxH3AddGuide` (frames for a picture or a clip, the `audio` input for a standalone file), the anchor is VAE-encoded into the sampler latent — so `keepsReference` drops its `ref_images.ref_image_N` / `ref_videos.ref_video_N` (and the matching `ref_video_audios.ref_video_audio_N`) or its `ref_audios.ref_audio_N` from the conditioning node. Wiring the same clip in as a reference on top of that asks the model to restate the clip it was just told to continue from, and pays for the attention context to do it. The row `reference` flag puts the wiring back where both are wanted. A row with neither flag can only be a reference, so its wiring always stays and the toggle shows on and locked: `skip` is how a row stops being used, and silently discarding an asset the user just added is worse than the wasted compute. The chat reads the same predicate, so an anchored row is neither attached nor numbered — the two halves cannot disagree about whether the caption may name a file.

`applyReferenceWiring` is its own control (`reference_wiring`, `order: 200`) rather than part of the `ref_videos` handler, because both sampling passes dig the anchor source back out of the conditioning node inputs (`anchorSourceRef` / `anchorAudioRef`): the reference inputs must survive until the last reader has had its go, and only then disappear from what the model is given. The `LoadVideo` / `LoadImage` / `LoadAudio` chain stays in the graph either way — the anchor chain consumes it — so the file preflight still counts the upload as used.

The three reference controls carry explicit `order`s — 90 pictures, 91 standalone audio, 95 clips — because the anchor machinery runs at the end of the `ref_videos` handler and digs every source back out of the conditioning node: the pictures and the audio have to be wired before it reads them. Leaving them to the order of the keys in `config.json` was already load-bearing for the pictures; making it a number says so.

The wiring from a row to the conditioning node lives in [`MiniMaxH3ReferenceRows.ts`](src/components/controls/MiniMaxH3ReferenceRows.ts) — `applyReferenceImages`, `applyReferenceVideos`, `applyReferenceAudios` — covered by [`MiniMaxH3ReferenceRows.test.ts`](src/components/controls/MiniMaxH3ReferenceRows.test.ts). Two rules in there have each already cost a broken render.

A row keeps the conditioning slot of its array index even when it is not wired, because the guide and anchor collectors address slots by index; compacting the wiring would silently move every later reference.

And an anchored row skips **reference scaling** (`ref_image_size: scale` with `ref_megapixels`): the anchor chain scales the clip to the video canvas itself, and `ImageScaleToTotalPixels` rounds that size to multiples of 32, which shifts the aspect — so a resample in front of the anchor lands on the canvas as a crop, and the frozen frames stop lining up with the generated ones at the seams. The knob keeps working for rows that only reach the model as references or guides.

### A seamless loop is two anchors and one join — IMPORTANT

**Setup loop** (the last control of R2V's advanced parameters, [`MiniMaxH3LoopSetup.tsx`](src/components/tabs/i2v/MiniMaxH3LoopSetup.tsx)) fills in both halves of a looping video in one confirmation: the same clip twice in `ref_videos` with the anchors on (`loopRows`), plus `length` and `interpolation_multiplier` on R2V; and the source video, `overlap`, `loop_overlap` and `loop` on Video join. What R2V then renders is the **bridge** — the clip's tail frozen into its first slots, its head frozen into its last ones — and Video join crossfades the clip into the bridge at each seam, where the two sides are the same frames, so the result replays without a cut. The user's remaining steps are the ones nothing else can do: generate the bridge, send it into the join's second slot, generate.

- The overlap lives on the **trim ladder** (`TRIM_MIN` / `TRIM_STEP` / `TRIM_MAX`, now shared with the reference-row slider): every rung is a `17m+5` the VAE freezes as it is, so the number the dialog shows is the number frozen and the number the join cuts. A value typed into the slider's number box is snapped before it reaches any of the four places it is written.
- Video join's seam is `overlap × interpolation`: the bridge is rendered at the multiplier, so the frozen overlap arrives in that file that many frames wide. The join's own slider maxima are the ladder's ceiling for the same reason — a seam the setup wrote must never be a number the slider cannot show.
- The end anchor asks for `KEYFRAME_MAX_FRAME`, not for the last frame of the bridge: a span that reaches the final frame is placed flush with the end, so the request is right whatever the length is.
- The dialog validates with the same `computeAnchorPlan` + `anchorPlanProblem` pair that refuses the generation, so a bridge too short to host both anchors is caught in the dialog instead of after a paid render. It also refuses an interpolation the bridge is too short to render (below 2 s the RIFE insert is skipped, and the seam the join was given would not exist in the file).
- It switches the run onto the source clip's own canvas, the size the row's «use this resolution» button writes (`useFileResolution` + `snapH3Size`), and stays out of the way when the browser cannot decode the file.
- It switches **latent upscale off**, once: the bridge is crossfaded into the source frame for frame, so it has to come out on the source's own canvas, while the upscale pass targets a megapixel figure rounded to multiples of 32 and the anchor fit chain crops the clip to that canvas — through it the frozen frames stop lining up at the seams. Turning it back on is the user's call, and nothing re-disables it after.
- **Writing the other tab goes through its persisted row.** A tab's form is `reset()` the moment the user switches away from it and restored from its `db.formState` row when they come back, so values written into a hidden tab's live form are gone before anyone can see them. `db.formState` is therefore the one place a cross-tab write survives, and `loopJoinState` merges into it — replacing the row would throw away what the tab held.

### A cover borrows its melody from a recording through ABC — IMPORTANT

The ACE Music Flash tab can perform a new version of an uploaded recording, and what carries the melody across is an **ABC score**: [`applyAbcCover`](src/components/controls/AbcCoverHandler.ts) inserts `LoadAudio` → `SheetSage2AudioToABC` and points the music node's `abc` input at the transcription, so the recording supplies melody and chords while the caption still supplies style, voice and instruments.

The chain is **inserted, never shipped**. `TextEncodeAceMusicFlash` is reachable from the output in every run, and a `LoadAudio` naming nothing fails validation, so a generation without a cover must not carry an empty one — the workflow ships `abc` as a literal `""` and the cover fills it in. The recording is a `skip` control: like the optional voices of Chatterbox Dialog it is reached through the toggle's handler ([`AbcCoverInput`](src/components/controls/AbcCoverInput.tsx)), never written to a node of its own, and the upload is not even mounted while the switch is off.

The same node writes the song's plan (`plan_mode: "generate"`, no control for it yet) and, on the `generate_abc` switch, a score of its own — but only when the `abc` input is empty, which a cover has already filled, so there the switch changes nothing.

---

## Key Patterns

### Form State Management

All tab forms use `react-hook-form` via `FormProvider`. The `WorkflowTabs` component creates a single form per tab and all controls subscribe via `Controller` or `useController`.

### Props a MUI text field does not know reach the wrapper `<div>` — IMPORTANT

`TextField` spreads every prop it does not recognise onto its root `<div>`, not onto the `<input>`/`<textarea>` — that includes `onKeyDown` and the `onChange`/`ref` pair `register()` returns. Key events still get there (they bubble), so a handler may test `e.key`; but `e.currentTarget` is the wrapper, so `e.currentTarget.value` and `.selectionStart` are `undefined`, and MUI types the handler `KeyboardEventHandler<HTMLDivElement>` to say exactly that. The element itself comes from the `inputRef` prop — which is what the caret-preserving edits in [`PromptInput`](src/components/controls/PromptInput.tsx) and [`ChatComponent`](src/components/chat/ChatComponent.tsx) use: write the value with `setValue(name, text)`, then restore the caret with `inputRef.current?.setSelectionRange(...)`. A key the browser already handles natively (a line break on Shift+Enter in a `<textarea>`) is best left alone: the native path keeps the caret and the undo history.

### Result Handling — results merge per node, leftovers are pruned when the run ends — IMPORTANT

Results arrive via WebSocket and are filed **per producing node** at `s.tab.result[tabName][id][type]`; `useResult()` reads that path, and `ResultOverrideContext` overrides it (sending media between tabs, replaying history). A run executes its nodes one after another, so an intermediate result — a YuE2 ABC score, a P-H3 expanded prompt — must not disturb what is already on screen: nothing clears the tab at generation start, each node simply replaces its own key.

What stops that from leaving debris: `setPrompt` records the tab's current generation (`s.tab.run[tab] = prompt_id`) and every `addResult` tags the node with it (`s.tab.result_run[tab][node]`). On `execution_success` `pruneResults` drops the nodes still tagged with an older generation — output the current workflow no longer produces disappears instead of hanging in the panel. A run started by another client registers no generation, and pruning is a no-op for it. `delResult` (a tab turning a side result off) removes the result and its tag together; the WS may also file a result under the `prompt_id` before `setPrompt` resolves the tab, and the relocation moves the tags with it.

**The `/api/view` cache-buster is per file, never global.** ComfyUI can rewrite a name the browser already cached, so each view URL carries a `noCache` token; `makeOutputUrl` mints one per `type/subfolder/filename` and keeps it, and `executed` invalidates only the files that node just wrote (`invalidateOutputUrls`). A single shared token looks identical until a second result arrives: the URL of every image, video and audio element on the tab changes, the audio element reloads and stops mid-playback, the picture re-fetches. `useImageURL` (input thumbnails) shares the same tokens.

### Dynamic Control Values

At runtime, the app reads the API JSON and replaces input values based on the current form state. The `useAPI()` hook provides the mapping between control names and node fields. **IMPORTANT**: all controls that are registered in react-hook-form should have a corresponding config.json entry. If control is handled somehwere else (by another control or handler), it should have its `id` set to `skip` explicitly.

### Uploaded input files: local copies and the pre-generation preflight — IMPORTANT

ComfyUI's `input` folder is not durable (in `compose.yml` only `./models` is a volume), while the persisted form state keeps naming those files for weeks. One referenced file that is gone makes ComfyUI reject the **whole** workflow with `prompt_outputs_failed_validation`, whose top-level message names neither the node nor the value — so `GenerateButton` decodes `node_errors` into `#<node id> <class_type>: <details>` and shows that ([src/api/validation.ts](src/api/validation.ts)).

Every upload registers its bytes in `db.uploads` under **the server filename it was first seen under** (`id === filename`, indexed by `filename`, `lastUsedAt` and `hash`), and every later name those same bytes get is a row in `db.uploadAliases` (`&name, hash`). The hash — SHA-256 of the bytes, [src/utils/contentHash.ts](src/utils/contentHash.ts) — is the identity that outlives a re-upload; the filename is only ever an address. `registerUpload` looks the hash up first, so re-sending the same photo (which happens every generation once the server wipes its folder) adds a row instead of a second Blob, and `lookupUpload` resolves a name with no copy of its own through its alias to bytes that never moved — which is what lets a history entry naming a long-dead file still be restored. `crypto.subtle` is undefined outside a secure context (the app is served over plain http on a LAN address), so the module carries a pure-JS SHA-256 and both paths are tested against the standard vectors. Records predating the hash get one lazily on first lookup (`fillHash`, off the caller's path); `renameUpload` awaits it, because that is the one path where a name would otherwise stop resolving.

**Retention is age and volume, never "the form stopped naming it" — IMPORTANT.** Nothing is deleted when a form value changes: a history entry, an Undo, or a tab nobody opened in a week all ask for that same name again, and the store cannot tell those apart from a deliberate removal. The startup pass drops a copy when it is older than `settings.upload_retention_days` (days, default 7; only an explicit `0` means never age out, while a negative or a blank row is junk and reads as the default) **and** no persisted `formState` row names it — under its canonical name or any of its aliases, which is what `referencedUploads` resolves; the reference check is what keeps a long-idle tab's own copies alive, since nothing else can refresh them. Both the age pass and the byte budget (`SOFT_QUOTA_RATIO` of `navigator.storage.estimate()`, and the quota error in `registerUpload`) evict in one order, `evictOrder`: expired unreferenced, unreferenced, expired referenced, referenced. A copy a form names is the last thing to go — with the input folder emptied on a schedule, losing it makes that generation impossible, not merely slower. `touchUpload` is what moves the clock, and the preflight calls it for every file the server still holds; without that touch, the copies of a form used every day age out under the user's hands. `navigator.storage.persist()` is requested because these copies are what makes a cleared input folder survivable.

`GenerateButton` runs one preflight per generation ([src/utils/filePreflightRun.ts](src/utils/filePreflightRun.ts), policy in the pure [src/utils/filePreflight.ts](src/utils/filePreflight.ts)) in two phases:

- **before the control handlers**, over the form values: each referenced file is probed with `HEAD /api/view`, a missing one is re-uploaded from the local copy, and the new name is written back with `setValue` — so every node the handlers then build already points at a file that exists;
- **after the handlers**, over the finished workflow: covers names the handlers put into the graph themselves, skipping everything the first phase confirmed, and applies the same rename to the form so previews and the next generation don't repeat the work.

Only names this client uploaded are candidates: the `<milliseconds>_` prefix every upload adds, or a registration in the store. Prompts, output names and model/LoRA selectors (`ltx2/ltx-2-19b-dev-fp8.safetensors` — always with a subfolder) are never candidates and could not be re-uploaded anyway. Array entries with `skip: true` or `enabled: false` are excluded, since their files never reach the graph. **Ref mods are excluded as well** — their ids and `serverFilename`s go to the collectors as an exclusion set: a mod's bytes live in `db.refModFiles` and `ensureRefModOnServer` is what restores them, while the mod's *id* is a form leaf, so treating that leaf as a filename re-uploads nonsense and rewrites the leaf, detaching the slot from its mod (the thumbnail then renders as an empty tile).

A restore counts only when the server really holds the bytes: the new name is probed once more, and a file that is absent or whose `content-length` differs from the local copy is reported lost instead of being renamed into the payload. A copy holding no bytes is never stored, is dropped when looked up, and the startup pass clears the ones older code left behind — a 404 body from `/api/view` is empty, so a backup fetched for a name the server never had was indistinguishable from a real one. That sweep runs on the `size` index (`where('size').equals(0)`); the alternative reads every stored video before the controls appear. The pre-v13 positional migration is one-shot per database: it marks itself done in a `schema.*` row of `settings`, which `collectSettings` skips on export, because finding those rows costs a read of every record and no code can produce that shape anymore.

`probeFile` is tri-state (`present | missing | unknown`): only a real HTTP 404 counts as gone; a timeout or a 5xx is `unknown`, so a wedged server is never mistaken for a mass deletion and nothing is re-uploaded. A file that is gone with no local copy aborts the generation with a message naming the control (`errors.files_lost`) rather than sending a doomed request. Files the server has and the store does not are fetched in the background after the prompt is sent (`cacheUnstored`, ≤ 20 MB each). Masks built by `I2IToggle` are deliberately not registered: they are rebuilt every generation and never appear in a form value.

**An upload never rides on the request that wakes the container — IMPORTANT.** The container starts on demand, and the request that starts it is the one most likely to be lost: the container comes up on network interfaces that did not exist a second ago, and a browser cuts its in-flight sockets when the network under it changes — a client on the host running ComfyUI sees Firefox report the anonymous `TypeError: NetworkError when attempting to fetch resource.`, and the front proxy logs the upload as a client-cancelled `499` in the same second it logs `Service comfyui started`. So `uploadToInputDir` ([src/api/files.ts](src/api/files.ts)) asks `wakeServer` first — one `GET /api/queue` with `cache: 'no-store'`, which is what starts the container, repeated while the budget lasts, because a probe that gets cut costs a request and a file that gets cut costs the user's re-upload — and only then sends the file; a send that is cut anyway, or that the proxy answers for a container that is not there, wakes once more and re-sends it once. Any HTTP answer short of a 5xx counts as awake, so an endpoint this deployment does not know does not burn the budget. `GenerateButton`'s warm-up is the same call, bounded by `FETCH_TIMEOUT_MS` so a dead container cannot freeze the generation in `WAITING`, while an upload — something the user asked for with a file in hand — gets the whole `SERVER_READY_TIMEOUT_MS`. `files.test.ts` pins the order (probe before file), the re-probe after a cut socket, the single re-send, and that a server which looked at the file and rejected it is not sent it again.

**A snapshot of a form backs its media up from the local copy, not from the server — IMPORTANT.** `useSaveSession` and `useSavePreset` store the bytes of every media file the form names, and they take them from `getFileForBackup` ([src/utils/uploadStore.ts](src/utils/uploadStore.ts)): the store's copy when there is one — reached through its alias, so a name the server already dropped still has bytes — and `/api/view` only for a file this client never uploaded. The input folder is the half that does not survive, so a save that insisted on downloading reported every expired file lost (`sessions.file_collect_failed`, `presets.missing_server`) and wrote a snapshot that could not be restored — while the next page refresh re-uploaded that very file from this store. Which copy lands in the snapshot is immaterial: a server name is minted per upload and never reused, so the two hold the same content. Reading locally also keeps a save from waking a container the user did not ask to wake. Only a file neither side has is reported, and `FileMissingError` still separates "gone" from "could not download".

### Restoring a past generation resolves its media first — IMPORTANT

A history entry stores form values with the filenames the server knew at the time. Writing them into the form directly is technically correct and awful in practice: those names are gone (the folder is emptied on a schedule, and a re-upload mints a new name), so the form fills with dead references — and, since retention asks what a form state names, the working copies the restore displaced start looking unreferenced too. So `LoadParamsButton` dispatches `actionEnum.RESTORE_HISTORY` and [`SnapshotApplier`](src/components/snapshot/SnapshotApplier.tsx) runs it through [`src/utils/restoreHistory.ts`](src/utils/restoreHistory.ts) before anything is written:

- a name the server still has is used as is;
- a name whose bytes are still in the store — reached through its alias — is brought back and re-referenced;
- **a name whose content the form already holds under another name reuses that working file** instead of uploading a duplicate: the hash makes "the same photo, re-uploaded" recognizable;
- anything else is reported lost, and its **field keeps the value the form had** — the payload simply omits it, because `useRestoreValues` only writes keys it is given.

Non-media fields come from the entry as they are. In a media array, a slot whose file cannot be restored keeps the file sitting in that slot now, and a slot with nothing to keep is dropped rather than left pointing at a dead name. Compound media fields (`i2i`) hold nested filenames the media walk does not produce, so they pass through and the preflight fixes them at generation time. The apply is undoable: a toast snapshots the form first, exactly as preset apply does. This is why `actionEnum.RESTORE` (cross-tab send, the ABC panel) stays a plain write — those values were uploaded moments ago and are already live.

### Tooltips vs. the `disable_help` setting — IMPORTANT

[`ThemeContext`](src/components/contexts/ThemeContext.tsx) sets `MuiTooltip` defaults `disableHoverListener` and `disableTouchListener` to the `disable_help` user setting (`settings.disable_help`). So when a user turns on "Disable tooltips", **every** `<Tooltip>` in the app stops showing — including ones that carry essential state, not just help text.

Functional/informational tooltips (e.g. explaining why a control is disabled or what a toggle currently does, like the bounding-box editor's snap/underlay buttons and the `NodeTimingsBar` segments) must stay visible regardless of that setting. Force them back on per instance:

```tsx
<Tooltip
    disableHoverListener={false}
    disableTouchListener={false}
    title={tr('...')}
>
    <span>{/* wrapper so a disabled child still receives hover */}</span>
</Tooltip>
```

Only leave `disableHoverListener`/`disableTouchListener` unset for genuine "help" tooltips that should honor the user's preference.

### LoRA Handling

LoRA loading is configured via `handler_options.lora_params` in config. The system dynamically inserts LoRA loader nodes and connects them to the model pipeline.

`output_node_ids` must name **every** node that reads the model: `insertNode` rewires each listed id to the same inserted loader, so a consumer left out keeps running the untouched weights. A modular sampler chain — `BasicScheduler` and `BasicGuider` both take the model, as in [`h3i_t2i.json`](public/api/h3i_t2i.json) and [`h3i_i2i.json`](public/api/h3i_i2i.json) — therefore lists both ids, where a single `KSampler` listed one.

For tab-specific LoRA loaders (e.g., `NunchakuQwenImageLoraLoader`), use the `classNameOverride` prop on `LoraInput`:

```tsx
<LoraInput
    name='lora'
    type='qwen'
    classNameOverride={isNunchaku ? 'NunchakuQwenImageLoraLoader' : undefined}
/>
```

### Dynamic Workflow Modification via Custom Handlers

For controls that need to modify the workflow based on runtime values (e.g., switching model loaders), create a custom handler using `useEventCallback` and pass it via `customHandler` prop:

```tsx
const useModelHandler = () => {
    return useEventCallback(
        (api: Workflow, value: string, control: controlType) => {
            const isNunchaku = value.toLowerCase().includes('nunchaku');
            if (isNunchaku) {
                // Replace model loader with NunchakuQwenImageDiTLoader
                api[control.model_loader_id] = { ...nunchakuLoaderNode };
                // Insert FluxKontextMultiReferenceLatentMethod nodes
                insertNode(api, control.sampler_id, 'positive', positiveRefNode);
                insertNode(api, control.sampler_id, 'negative', negativeRefNode);
            } else {
                // Standard mode
                api[control.node_id].inputs[control.field] = value;
            }
        },
    );
};

<ModelSelectAutocomplete
    name='model'
    type='qwen'
    customHandler={modelHandler}
/>
```

The `control` object contains extra fields from config.json (e.g., `model_loader_id`, `sampler_id`). **CRITICAL**: never hardcode node IDs, they should be either passed via config.json control fields or collected from the other known nodes (by tracking inputs backwards).

### ArrayInput `skip` / `skip_chat` (per-item) — IMPORTANT

Every `ArrayInput` item carries two **universal** per-item toggles (no opt-in), injected centrally in `ArrayInput.tsx` and flowing through the same per-item name-remapping as the tab-supplied children, so they register as `name.<index>.skip` / `name.<index>.skip_chat` (compact dialog and list mode alike). Skipped items render dimmed.

- **`skip`** — the item is excluded from **generation** ("as if it doesn't exist").
- **`skip_chat`** — the item is excluded from the **first chat message** (asset needed for generation but that would confuse the chat, e.g. a drift-fighting keyframe).

The two flags are **independent** — each consumer reads only its own flag. The full array always stays in the form; the "effective value" is a **pure derivation at the read boundary, never a second stored copy** (a filtered copy + sync effect would be fragile and is deliberately avoided).

Where it's honored:
- **Generation handlers** filter to the active entries before numbering slots or building nodes — use `activeEntries(entries)` from [`src/utils/arraySlots.ts`](src/utils/arraySlots.ts) (canonical, tested). Handlers that already gate on a per-item `enabled` toggle add `|| v.skip` to that check (`enabled` = permanent state, `skip` = temporary).
- **The tab's own "is there anything to generate"** — read the list only through `activeEntries`, never with `.some`/`.map` on the watched value. A file arriving from another tab (`useSendResult` → `useRestoreValues`) lands as a **bare filename string** over the array field and `ArrayInput` folds it into a row on the effect that follows, so a tab that reads the field in that frame sees a string; `activeEntries` answers "no entries" where `[].some` would throw and take the whole tab down with it (it is how a send-back looks like "nothing happened").
- **Chat** filters in exactly one place: `resolveAttachments` ([`src/components/chat/chatAssets.ts`](src/components/chat/chatAssets.ts)), which `ChatComponent` calls for the attached media and the H3 first-message transform calls to compare labels against attachments. It drops `skip_chat`, `skip`, and anchor-only rows. Two implementations of that filter is how a label came to name the wrong thumbnail.

**Compact vs. positional renumbering — pick per consumer and keep it internally consistent:**
- **`refmods`** uses **compact** renumbering: `useMiniMaxH3RefModHandler` resolves the active mods to a list and fills loader slots `mod_1..mod_N` in order (no gaps). Nothing in the caption numbers them — a mod owns no reference label (see the `mapping:` section).
- **Image edit arrays** (`images` on P-H3 Edit and H3 Image Edit) use **compact** renumbering too: the conditioning slots and the `<Picture N>` labels in the prompt come from the same active-entry order, so a skipped row must close the gap ([`PH3ImagesHandler.ts`](src/components/controls/PH3ImagesHandler.ts), [`H3IImagesHandler.ts`](src/components/controls/H3IImagesHandler.ts)). On H3 Image Edit the chat numbers the same list by attachment order, so its `<Picture N>` matches the conditioning slot of that number only while a row is skipped for both consumers (`useMiniMaxH3ImageEditFirstMessageTransform` reads `skip_chat`, the handler reads `skip`).
- **R2V reference arrays** (`ref_images`/`ref_videos`/`ref_audio`) use **positional** skip: the handler does `if (!v.image || v.skip) return;` keeping the original index and leaving the skipped slot unassigned. `collectKeyframeEntries` in [`src/components/controls/MiniMaxH3KeyframeHandler.ts`](src/components/controls/MiniMaxH3KeyframeHandler.ts) reads node inputs by **original** index, so positional is what keeps the keyframe collector aligned — do not switch these to compact renumbering without updating the collector.
- **Drama3 voices** (`speakers`) use **positional** numbering, and here the position is *user-visible text*: the node slot `voices.voiceN` and the `<|speaker:N|>` tag the script tags its lines with are the same number, so a skipped or empty row keeps its number and the rest must not shift. The chat is told the mapping instead of guessing it — `drama3Cast` + `formatDrama3SpeakersLine` in [`src/utils/drama3.ts`](src/utils/drama3.ts) is shared by the handler and by the first message, so the graph and the script can never disagree about who is speaker N.

### A file sent from another tab lands in `ArrayInput` — and `max` is a hard cap — IMPORTANT

`useSendResult` restores a cross-tab send by writing a **bare filename string** over the target tab's array field, and `ArrayInput` is what turns it back into rows — either the string lands on the array field itself, or on a separate field named by `receiverFieldName`. Both paths place it by `receiverPlacement`: the default `append` takes the first empty row, else a new one at the end; `replace-first` overwrites row 1 and leaves the rows behind it alone. The second one is for a tab whose first row is *the picture it edits*: when Ideogram 4.6 Edit sends its own result back, that result is the next iteration of row 1, and appending would leave the tab editing the picture it just replaced while the new one sits as a mere reference.

**`max` must hold on every path that adds a row.** The trap is an add loop that awaits an upload per file and re-reads `value.length` between them: `value` is this render's snapshot from `useWatch`, so its length sits still through the whole loop and a multi-file pick walks straight past the cap — which is how the compact file picker behaved. Compute the room once, up front, and route the adds through `appendFiles` / `appendSlots`, which slice to `roomForNewSlots(...)` and toast the overflow. `ArrayInput.test.tsx` picks four files into a two-slot array and two files into an almost-full three-slot one.

**The receiver name in `WFTab` is the field a send writes — both send paths must read it.** A tab declares what it accepts as `receivers={[{ name: '<form field>', acceptedTypes: 'images' }]}`, and `useRestoreValues` skips any key the target has neither a config binding nor a mounted control for, so sending a file under a name the target does not declare is a click that does nothing, with no error and no toast. That is why `SendResultButton` resolves the field with `receiverFieldFor(receivers, targetTab, type)` from `useSendResult.ts` rather than relying on its `fileField` default: the "send to" menu always read the declaration, while the button wired straight to one tab (`sendTargetTab`) sent under the literal `'image'` — which quietly disabled the send-back button of every edit tab whose array is named otherwise (`images` on P-H3 Edit, H3 Image Edit and Ideogram 4.6 Edit, `reference_images` on Qwen Image Edit), and left it working only where the receiver happens to be called `image` (Flux Kontext, the upscale tabs). `SendResultButton.test.tsx` asserts the dispatched restore is keyed by the declared receiver name.

### Drag-to-reorder list items (dnd-kit) — IMPORTANT

Asset arrays (`ArrayInput`) and the LoRA chips (`LoraInput`) both let the user drag items to reorder them. Both are `@dnd-kit/core` (`DndContext` + `MouseSensor`) + `@dnd-kit/sortable` (`SortableContext` + `useSortable`) + `react-flip-toolkit`, and the combination has one non-obvious requirement. Break it and you get the classic **"item springs back to its old position, then jumps to the new one"** glitch on drop:

- **The same stable item id must be the React key AND the `useSortable` id AND the `SortableContext` `items`** — all three the same id. Index-based keys (an array index, or MUI Autocomplete's `getTagProps({ index }).key`) mis-associate the DOM nodes across a reorder, so the item snaps back home before settling.
- **Wrap the list in `Flipper`/`Flipped` keyed by that same id** (`Flipper flipKey={ids.join(',')}`, `Flipped key={id} flipId={id}`). The FLIP layer is what animates each item smoothly from its old slot to its new one on drop — without it the reorder looks jumpy.
- **`MouseSensor` with `activationConstraint: { distance: 8 }`** so a plain click on an item (e.g. a LoRA chip, which opens the strength dialog) does not start a drag.
- The reorder itself is a pure `arrayMove(values, oldIndex, newIndex)`: `LoraInput` keys it on the id via [`reorderById`](src/utils/lora.ts) (tested in `lora.test.ts`); `ArrayInput` uses `useFieldArray.move(old, new)`.

Both are tested: `ArrayInput.test.tsx` and `LoraInput.test.tsx` (the latter asserts the chips carry `aria-roledescription="sortable"` and that a click still opens the dialog).

### Heavy/rare subtrees must stay out of the main chunk

The main chunk is kept lean by dynamic-importing rarely loaded code; keep it that way when adding features:

- **`SectionAccordion` has a `lazyContent` prop** — children mount only on the accordion's first expansion (`TransitionProps.onEntered`). MUI keeps `AccordionDetails` children mounted while collapsed, so IndexedDB queries and heavy widgets inside a collapsed accordion otherwise run at page load. Used on the History panel (its cards, `ArenaDialog`, `DiffViewer`) and the advanced filters.
- **Heavy rare libraries are isolated in their own lazy module**, not just lazy-mounted: `DateFilterFields` holds the only `@mui/x-date-pickers` + dayjs usage (175 KB chunk), `DiffViewer` owns `react-diff-viewer-continued` + `diff`. If a common file imports them statically, they move back into main.
- **`lazy()` + `<Suspense fallback={null}>` for on-demand widgets**: `MaskEditor` (loaded when `I2IToggle` inpainting is enabled), `MossLayoutEditor`, `lamejs`, chat prompts (see the chat section).
- **`lodash` must not be used — import from `lodash-es` only.** The CJS `lodash` defeats tree-shaking (Rollup inlined the whole 544 KB bundle); `lodash-es` keeps only the used functions (~110 KB → a few KB).

### Crash reporting — the page has to report itself — IMPORTANT

A phone has no console, and React unmounts the whole tree on any uncaught render or effect error, so a crash reads as "the controls appeared and then vanished" with nothing for the user to show anyone. Three layers, all of them load-bearing:

- **`window` level** — `installCrashReporting()` in [`src/utils/crashOverlay.ts`](src/utils/crashOverlay.ts) listens for `error`, `unhandledrejection` and `vite:preloadError` (a lazy chunk that failed to fetch or parse — in Vite 6 the failure sits on `event.payload` and is rethrown, so the rejection handler sees it as well) and renders the report as plain DOM: no React, no MUI, no theme, because those are frequently the things that broke. Importing the module installs the listeners, and [`main.tsx`](src/main.tsx) keeps that import **first** — ES modules are evaluated in source order, so a module that throws while it is being loaded still reaches a page able to say so. The inline script in [`index.html`](index.html) queues whatever happens before the entry module is fetched; the module drains that queue and sets `window.__earlyCrashes = null`.
- **Fatal vs. dismissible** — a rejected promise usually leaves a working page behind, so its report can be dismissed; a render/window/chunk failure cannot. `isSameCrash` in [`src/utils/crashReport.ts`](src/utils/crashReport.ts) merges the duplicate reports that one failed chunk produces, and at most three problems are shown. The panel is `user-select:text`, and its copy button falls back to a selected `<textarea>`: over plain http on a LAN address `navigator.clipboard` does not exist, which is exactly where a phone tester is pointed.
- **React level** — [`ErrorBoundary`](src/components/ErrorBoundary.tsx) wraps the tree in [`main.tsx`](src/main.tsx) and reports to the overlay. [`CrashBoundary`](src/components/CrashNotice.tsx) is the in-place variant — the name of the broken section, its message, and a retry — used around each tab in [`WorkflowTabs.tsx`](src/components/WorkflowTabs.tsx) and around each side panel in [`App.tsx`](src/App.tsx), so one broken panel cannot take the generation controls down with it. A boundary given a `fallback` deliberately does not report to the overlay: the notice already carries the message.
- **A failed resource is not a crash.** An `<img>` or `<script>` that 404s reaches the same `error` event carrying neither a `message` nor an `error` object, and that absence is the filter. Do not replace it with a comparison of `event.target` against `window`: under jsdom those are different objects, and the filter then silently stops working in tests.
- **The overlay cannot use the app locale** — it lives in IndexedDB, which may be part of what broke — so it translates through `createPolyglot` using `navigator.language`, and `refreshCrashOverlay()` redraws once the locale file arrives. Keys are `errors.crash_*` in both locale files, and the test polyglot fails them when one is missing.
- **Reports are symbolicated offline, never in the page.** `build.sourcemap` is `'hidden'`: the `.map` files are written without being referenced from the bundles, and the last step of `yarn build` (`scripts/collect-sourcemaps.mjs`) moves them out of `dist` into `sourcemaps/<version>/` — a published map is a published source, and a phone should not download megabytes it never asked for. `yarn symbolicate report.txt` (or the report on stdin) rewrites the `index-<hash>.js:208:80139` frames of a pasted report into `src/...` positions with the original line, using the dependency-free reader in [`src/utils/sourcemap.ts`](src/utils/sourcemap.ts). The `version:` line of a report and the content-hashed bundle names identify which build it came from; if those maps are not on disk, check out that tag and build it.

---

## Common File Locations

| What | Where |
|------|-------|
| Tab component | `src/components/tabs/<Name>.tsx` |
| Tab API workflow | `public/api/<name>.json` |
| Tab config | `public/conf/config.json` → `tabs.<key>` |
| Tab registration | `src/App.tsx` → `<WorkflowTabs>` children |
| Default values | `public/conf/config.local.json.example` |
| Redux slices | `src/redux/*.ts` |
| Custom hooks | `src/hooks/*.ts` |
| Controls | `src/components/controls/*.tsx` |
| Tab layout | `src/components/WorkflowTabs.tsx` |
| i18n locales | `src/i18n/locales/*.ts` |
| Chat component | `src/components/chat/*.tsx` |
| LLM system prompts | `src/components/chat/prompts/*.ts` |
| LLM config | `public/conf/config.json` → `llm` |

### i18n Reminder

**Every new component, control, or tab MUST have i18n keys.** When creating a new UI component:

1. Add keys to `src/i18n/locales/en.ts` (base English translations).
2. Add the same keys to `src/i18n/locales/ru.ts` (Russian overrides — can use English text as placeholder).
3. Use `useTranslate()` hook (`tr('key.path')`) for all user-facing strings: labels, placeholders, button text, error messages, tooltips.
4. Never hardcode UI strings in components — always use `tr()`.

Keys should follow a hierarchical pattern: `controls.<component_name>.<field>`, `tabs.<tab_name>.<field>`, `toasts.<message>`, etc.

### Before using any control component — read its source

**Always read the component source file before using it.** Controls like `SelectInput`, `SliderInput`, `SelectControl`, etc. have their own label handling pipeline:

- `SelectInputBase` prepends `controls.` to the `label` prop: `` label={`controls.${label || props.name}`} ``
- `SelectControl` then calls `tr(label)` on the result
- Same pattern: `SliderInput` → `SliderControl` → `tr()`

This means:
- Pass **raw key names** (e.g. `label='ref_image_size'`), NOT pre-translated values (`label={tr('controls.ref_image_size')}`)
- The full key resolves to `controls.ref_image_size` → translated via `tr()`
- For `choices` in `SelectInput`, pass translated values via `tr()`: `{ text: tr('controls.scale_match'), value: 'match' }`
- For direct `tr()` usage (not through a control component), use the full path: `tr('controls.ref_image_size')`, `tr('controls.scale_match')`, etc.

**Rule:** When adding a new UI element, read the relevant control component source first to understand its i18n pipeline. Never guess how a component handles labels or translations.

### After iterative fixes — ask about updating AGENTS.md

If fixing an issue took multiple attempts, once the user confirms the result is satisfactory, ask: "Can/should I update AGENTS.md with what we learned?" This captures lessons learned and prevents repeating the same mistakes.

---

## Development Commands

### Linting + Typecheck

**Always use `yarn lint` to run both ESLint and TypeScript checks.** Do not use `npx eslint` or `yarn tsc --noEmit` directly — they may invoke mismatched versions or skip project reference checking.

```bash
yarn lint            # eslint . and tsc -b --noEmit, at the same time
yarn lint --fix      # passes --fix through to eslint
```

`yarn lint` combines linting and typecheck in one command ([`scripts/lint.sh`](scripts/lint.sh)). TypeScript uses `tsc -b` (project references mode) to correctly resolve all files and catch module errors. The two share nothing, so they run at the same time, each writing its own report to a file so that the two cannot come out interleaved.

**`eslint-disable-next-line react-hooks/exhaustive-deps` is strictly prohibited.** Never silence `react-hooks/exhaustive-deps` — no `eslint-disable-next-line`, `eslint-disable`, or any inline suppression. The rule catches real stale-closure bugs; suppressing it hides them. If an effect/hook references a reactive value that isn't in the dependency array, fix the code instead: add the dependency, or restructure so the referenced value is genuinely stable — e.g. a `useMemo`-derived array, or a latest-ref (a `useRef` whose `.current` is updated each render) to read the current value inside the effect while keeping the dependency array on a stable key (e.g. the joined id string, as in `useModThumbURLs` / `useRefModMeta`). Do not suppress the rule to make lint pass.

### Testing (mandatory before deploy)

Tests run with **Vitest** (config in [`vitest.config.ts`](vitest.config.ts), jsdom environment, `@testing-library/react` for components). **`yarn build` runs the full test suite and fails if any test fails** — a deployable build cannot be produced with a red suite:

```bash
yarn test            # runs the full suite once (vitest run)
yarn test:watch      # dev mode (vitest)
yarn build           # tsc -b && vitest run && vite build
yarn build:fast      # vite build only — a second build of already-checked sources
```

**Both build commands are [`scripts/vite-build.sh`](scripts/vite-build.sh)**: with `--check` first it is `yarn build` (typecheck, suite, bundle, then the sourcemap step), without it `yarn build:fast`, which only bundles. The fast one is for a second build of sources that were gated moments earlier — `scripts/deploy-all.local.sh` uses it for the SFW bundle it produces right after the main one. A deploy that runs alone never uses it: `scripts/deploy-sfw.local.sh` goes through the full gate.

**Arguments of a build command reach `vite build`, and that is why the build is a script and not a package.json command line.** yarn appends the arguments of `yarn build <args>` to the end of the whole command string, so in `tsc -b && vitest run && vite build && node scripts/collect-sourcemaps.mjs` the `--mode sfw` of `yarn build --mode sfw` lands on the sourcemap step and vite bundles the default mode. `.env.sfw` is what sets `VITE_APP_TITLE` (the page title) and `VITE_FILTER_LORAS` (which LoRAs [`LoraInput`](src/components/controls/LoraInput.tsx) offers), so a build that loses the flag is not the SFW app.

**A test that renders a component with a missing i18n key fails.** The test polyglot is seeded from the real `en` locale ([`src/testUtils.ts`](src/testUtils.ts)) and records every key no locale defines (`onMissingKey` → `src/i18n/missingKeys.ts`); the setup asserts the set after each test instead of letting node-polyglot's `console.warn` scroll past — vitest owns the console after setup files run, so the hook has to sit on the polyglot. Tests therefore pass **real** translation keys (`label='controls.settings'`), never invented ones.

Test files are colocated with the code as `*.test.ts(x)` under `src/` and are type-checked by `tsc -b` (part of the app project, included by `tsconfig.app.json`). Pure logic lives in `src/utils/*` and `src/api/utils.ts`; keep it free of React so it stays testable without jsdom. Component tests use the `@testing-library/jest-dom` matchers — a test file using them must `import '@testing-library/jest-dom/vitest'` for the types (the runtime setup already loads it via [`src/testSetup.ts`](src/testSetup.ts)).