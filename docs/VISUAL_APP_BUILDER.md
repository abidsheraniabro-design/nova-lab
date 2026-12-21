# Visual App Builder

Open **UI Designer** (Phase 4 **Visual Builder** tab), choose a project, and add components from the left panel or drag a catalog item onto the canvas or into a container group. Drag existing layers to reorder or re-parent them; drop onto the canvas to move a layer to the root. Select a layer to edit supported text, color, background, padding, radius, margin, alignment, and base width/height values. Use the layer list to select, reorder, duplicate (full subtree), or delete layers. Undo/redo history is kept in memory for the current editor session (up to 40 steps).

## Screens and navigation

A project can contain up to 40 screens (each with up to 500 total components per save and a 32-level nesting limit). **Add screen** creates a new blank screen; the screen dropdown switches screens and remembers the active screen. Component positions, screen dimensions, backgrounds, framework (React or React Native / Expo), breakpoints, and reusable definitions persist per project in SQLite (migrations 3, 5, and 8).

Select a **button** and choose **Navigate to** to target another screen. The generated app code maps screen IDs to indexes and passes `onNavigate={setActive}` to each screen; single-screen generation accepts an optional `onNavigate` prop only when a target resolves. Targets that no longer exist (or the current screen) are not linked.

## Reusable components

Select a layer in the canvas or layer list and enter a name in **REUSABLE → Save selection**. The selected layer and all descendants become a self-contained, primitive-only project definition. Nested reusable instances inside the selection are expanded with instance-prefixed IDs so definitions cannot create cycles. Definitions are limited to 200 nodes, 12 KB per component props, and 200 KB of JSON.

Use **Insert** on a saved definition to add an instance (into the selected container when one is selected, otherwise at the root). Instances preview the expanded definition in the canvas and show a **Reusable** label in the layer list. **Update** replaces a definition with the currently selected subtree; every existing instance updates on the next render/save. **Delete** removes the definition; existing instances remain as missing placeholders until you remove them. Definitions cannot contain other reusable instances directly (save-time expansion flattens them), and generated code expands instances into ordinary primitive nodes. Name collisions within a project are rejected case-insensitively.

## Responsive breakpoints

The toolbar shows the project's breakpoints. Defaults are Mobile 390 px, Tablet 768 px, and Desktop 1024 px; a project can have 1–4 breakpoints with widths from 240 to 1600 px, edited through the width field next to the breakpoint buttons. Selecting a breakpoint sets the canvas width and the active breakpoint.

Each primitive component can store per-breakpoint overrides for **width**, **height**, and **hidden**. Enter values in **RESPONSIVE OVERRIDES** or drag the resize handle while a breakpoint is active (resize writes width and height to that breakpoint). Hidden components are shown dimmed with a breakpoint badge on the canvas. Web code generation emits `@media` rules bounded by adjacent breakpoint widths with `!important` declarations; React Native generation imports `useWindowDimensions()` and applies conditional style spreads (for example `novaViewport >= 768 ? ... : ...`). Reusable definitions preserve responsive overrides on their nodes.

## Project image assets

Select an **image** component to bind an image source:

- **Bound project asset** lists image files found under the project folder (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.ico`, `.bmp`). The scan is read-only and bounded (depth 8, 200 assets, 10,000 entries); protected build/dependency folders, hidden folders, and symbolic links are skipped.
- **Image source or URL** accepts a project-relative path or a remote/data URL. Binding a project asset stores the relative path in the image source. Relative paths are emitted as `<img src="...">` for React and `{ uri: "..." }` for React Native.
- Previews are requested from the main process only for regular project files up to 2 MB and returned as data URLs.
- **Import image…** opens a native file picker. After a second confirmation dialog, a regular image up to 5 MB is copied into the project's `assets/` folder with a sanitized, collision-safe filename and logged as `builder_asset_import` in execution history. Nothing is copied when either dialog is cancelled.

## Code generation and export

**Generate app code** renders all screens as `src/App.tsx`: a React component with a simple nav bar or a React Native component using `View`/`Pressable`/`ScrollView`, `useState` screen switching, and `onNavigate` handlers. **Current screen** renders one screen as `src/screens/<ScreenName>.tsx`. The preview is a source text panel; enter a project-relative path and use **Approve and write file** to review the native confirmation. Existing files are backed up first (20-snapshot retention), and files are written atomically. Generated output is limited to 2 MB per export, supports component/navigation/responsive/definition expansion limits (5,000 resolved nodes per generated screen at runtime), and may require framework-specific follow-up, dependency installation, or test/build work. It is not executed as an app by the visual builder.

**Prompt to App** asks one selected, connected Phase 3 agent to return JSON for multiple screen schemas. Only the prompt is sent; files are not attached. The JSON is validated and converted into editable screen nodes. Provider availability and billing rules are unchanged from Phase 3.

## Persistence and save flushing

Visual builder edits are debounced (250 ms) through a serialized save queue in `src/builder-save-queue.ts`. New edits replace a pending payload; explicit actions (screen switch, add screen, framework change, breakpoint width) flush immediately. Pending edits flush when the workspace unmounts, the project changes, the document becomes hidden, or on `pagehide`/`beforeunload`. Writes are serialized so a slow save cannot overtake a later flush, and save errors are reported without blocking subsequent writes. The save validation rejects invalid trees, duplicate IDs, oversized props, invalid responsive values, and unsupported types.

## Current limits

Fixed component catalog; limited properties; no drag-and-drop visual resizing for nested definitions or editing of definition internals; no automatic screen deletion UI; no backend/API/database scaffold generation, dependency installation, screenshot-to-code, React Native runtime preview, or real-device testing; local relative image paths in generated React Native code require bundler asset resolution or a remote URL. Windows GUI click-through remains user-side.
