# Literal Tuple Relation Paths

Drizzle Include initially accepts literal tuple Relation Paths in `parse` rather than arbitrary dynamic path collections. This preserves exact generated With types for Drizzle query inference, trading runtime input flexibility for the library's core value: accurate typed output from known Relation Paths.
