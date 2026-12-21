# Visual App Builder

Open **UI Designer**, choose a project, and add components from the left panel or drag a catalog item onto the canvas. Select a layer to edit its supported text, color, background, padding, radius, width, height, and alignment values. Use the layer list to select, duplicate, delete, or change order. Screen dimensions and framework are stored per project in SQLite; undo/redo history is kept in memory for the current editor session.

**Generate editable code** renders the current screen as React or React Native TSX. The preview is a source text panel. Enter a project-relative path and use **Approve and write file** to review the native confirmation; existing files are backed up first. Generated output may require framework-specific follow-up and test/build work. It is not executed as an app by the visual builder.

**Prompt to App** asks one selected, connected Phase 3 agent to return JSON for one screen. Only the prompt is sent; files are not attached. The JSON is validated and converted into editable screen nodes. Provider availability and billing rules are unchanged from Phase 3.

Current limits: fixed component set; limited properties; no robust nested canvas interaction, image asset management, multiple-screen navigation code, full app scaffolding, or integrated React Native runtime preview.
