# Document rendering and readback

Part of [human document presentation](document-presentation.md); loaded with it.

Use the destination's supported headings, lists, tables, links and emphasis.
Markdown renderers control typography; do not promise custom CSS, colors, fonts,
rich controls or collapsed states that the actual destination cannot support.
Provider-specific controls and workflow/review states need their own selected
contracts and capability checks; this baseline supplies none.

Inspect the rendered result at a realistic width when the destination/tool allows
it. Check hierarchy, readable wrapping, navigation/anchors, labels and any selected
expanded/collapsed states. Read back the actual saved artifact as required by
[publication verification](publication-templates.md#verify-the-published-artifact).
Distinguish source inspection from rendered readback and report unavailable
checks precisely. A local preview is not evidence of the remote saved rendering.
Preserve facts, human edits, accepted content and source authority during changes.
