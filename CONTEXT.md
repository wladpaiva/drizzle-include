# Drizzle Include

Drizzle Include defines the language for turning relation path requests into Drizzle relational query input.

## Language

**With**:
A relation-selection object used as the `with` value in a Drizzle relational query.
_Avoid_: Include, with props, relations object

**Relation Path**:
A dot-separated path that names one or more relations reachable from a Drizzle query root.
_Avoid_: include string, path string, nested relation string

**Normalized Relation Path**:
A **Relation Path** after empty segments have been removed.
_Avoid_: sanitized path, cleaned path

**With Template**:
A complete allowed shape for a **With**, including relation options that should be preserved when matching **Relation Paths**.
_Avoid_: include template, allowlist, schema

**Query Root**:
The Drizzle relational query entry point from which **Relation Paths** are interpreted.
_Avoid_: table helper, model, entity

## Relationships

- A **Relation Path** selects every ancestor relation needed to reach its requested descendant relation.
- A **Relation Path** does not select descendant relations beyond its final relation.
- A **Relation Path** outside the **With Template** is ignored.
- An empty **Normalized Relation Path** is ignored.
- Overlapping **Relation Paths** merge into one **With**.
- A **With** belongs to exactly one **Query Root**.
- A **With Template** provides relation options for every selected relation.
- A **Relation Path** is interpreted from exactly one **Query Root**.

## Example Dialogue

> **Dev:** "If the **Query Root** is `users`, does the **Relation Path** `posts.comments` also select `posts`?"
> **Domain expert:** "Yes. A **Relation Path** selects the ancestors needed to reach its requested descendant, but it does not select descendants beyond its final relation."

## Flagged Ambiguities

- "include" was used to mean **With** early in the project. Resolved: the project follows Drizzle language and uses **With** for the relation-selection object.
