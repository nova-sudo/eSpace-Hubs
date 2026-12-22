# Requirement scoping framework

Turns one client requirement into frontend tasks that can be built, reviewed and shipped separately. Version 1.0.

## Use it

1. Copy `TEMPLATE.md` to `docs/requirements/<REQ-ID>.md`. For a small ticket, paste `TEMPLATE-quick.md` into it.
2. Fill Sections 0 to 3 before writing any task.
3. Copy each Section 4 block into its own ticket and link back to the file.
4. Start only when the Section 6 list is complete.
5. During the sprint, log every addition in Section 7.

Short of time? Never skip these three: the client's exact words, the states list, and Given / When / Then.

## Bottleneck numbers for Section 7

| # | Name |
| --- | --- |
| 1 | Happy-path criteria only |
| 2 | "While you're in there" request |
| 3 | Review gap filed as a bug |
| 4 | Undiscovered dependency |
| 5 | Design drift |
| 6 | Gold-plating |
| 7 | Bundled ticket |
| 8 | Definition of Done not estimated |
| 9 | Late non-functional requirement |

## Example

See `REQ-042-example.md`.

## Changing the template

Open a pull request with the ticket that showed the problem. Keep headings stable, because tools may read them later.
