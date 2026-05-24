# Board Stage Arrow Redesign Design

## Goal

Make board arrows object-based instead of freehand-first: stage cards can connect to other stage cards as tracked relations, notes can connect visually without tracking, and the extra free text box tool is removed.

## Behavior

- Every stage card exposes left and right connector handles while the arrow tool is active.
- Every note exposes connector handles while the arrow tool is active.
- Dragging from a connector starts an arrow from that object edge.
- Releasing on a stage card connector or note connector attaches the arrow to that target object.
- Stage-to-stage arrows are tracked relations. They store source and target stage card ids, follow card movement, and appear in the tracked path text.
- Stage cards may emit multiple tracked arrows to represent branches.
- Note-involved arrows are normal visual arrows. They store note endpoints where applicable but do not set `tracked`, `sourceStageBlockId`, or `targetStageBlockId`.
- The free text box tool and its rendering entry are removed from the UI.
- Existing saved `texts` are tolerated by scene parsing for backward compatibility, but new text boxes cannot be created from the board.

## Ordering

Stage ordering is derived from arrow direction. A card with no incoming tracked arrows is a starting stage. Multiple outgoing arrows represent branches. Manual start selection can be added later, but is out of scope for this pass.

## Visual Design

Notes use a brown-yellow paper style with a rougher, bark-like tone. Connectors are visible only while creating arrows.

## Testing

Regression tests cover connector-to-connector creation, note arrows not being tracked, branch arrows from one stage, text tool removal, and existing stage arrow follow behavior.
