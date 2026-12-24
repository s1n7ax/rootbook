# Each property counts its own trees, per kind

The owner has trees on several pieces of land and wants to manage them apart. So a property is a record of its own, every tree is in exactly one, and a tree's ID is its kind and a number that counts only in its property: Coconut 1, Coconut 2, Mango 1. The IDs are on tags in the gardens, so changing the scheme later means writing new tags.

## Considered Options

- **A label on each tree, with one list of numbers.** Rejected by the owner: with ten trees on one property, the first tree on the other would be number 11.
- **P01, P02, ... in each property.** It was built like this first, for one garden. The owner prefers an ID that says what the tree is.
- **Letters of its own for each property, such as H01.** The tag alone would then name one tree. Rejected by the owner.

## Consequences

- An ID is only unique within its property. Wherever trees of several properties are shown together, the property's name has to be there too. The records point at a tree with a hidden id.
- An ID stays taken in a property after its tree was corrected or moved, so that an old tag or note never means another tree.
- An entry remembers in which property it was done, because a tree may be moved later. The materials that are kept there are counted from that.
