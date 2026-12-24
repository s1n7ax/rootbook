# Rootbook

Rootbook keeps the records of one person's trees, from the day a seedling is bought, and says when the next job on them is due.

## Language

### Trees

**Property**:
A piece of land where trees stand. Every tree is in exactly one, and each property counts its own trees.
_Avoid_: Garden, land, site, location, tag

**Tree**:
One plant that is tracked on its own, from seedling to grown tree. It is still a tree while it sits in its polybag, and after it dies.
_Avoid_: Plant, palm, seedling

**Tree ID**:
The name of one tree in its property, made of its kind and a number, such as Coconut 1. It is also on the tag next to the tree. It is never used for another tree of that property.
_Avoid_: Number, code, tag

**Earlier ID**:
A Tree ID that a tree had before it was corrected or moved, such as P01. It stays taken in the property where the tree had it.
_Avoid_: Old ID, former ID

**Kind**:
What species a tree is, such as coconut.
_Avoid_: Species, category

**Type**:
The variety and class written on a tree's papers, such as "PP PB (ordinary)".
_Avoid_: Variety, breed

**Status**:
The state a tree is in: in polybag, planted, growing, sick or dead.
_Avoid_: Condition, health

### Work

**Event log**:
Everything that has happened to the trees, in date order.
_Avoid_: History, journal, diary

**Entry**:
One line of the event log: a date, the trees it is about, an action and its details.
_Avoid_: Event, record, log

**Action**:
What an entry says was done: Bought, Hole dug, Planted, Fertilizer, Watering, Mulching, Pest / disease, Measured or Other.
_Avoid_: Activity, event type

**Job**:
Something that still has to be done, once or repeatedly, for one tree, several trees or none. Marking it done makes an entry.
_Avoid_: Task, to-do, next action, reminder

**Reminder**:
The phone notification that says which jobs are due. It is the message, never the job itself.
_Avoid_: Alert, alarm

**Fertilizer plan**:
The list of which fertilizer a kind of tree gets, at which age, how often and how much. Fertilizer jobs come from it.
_Avoid_: Fertilizer schedule

**Rainy day**:
A coming day whose forecast has enough rain to wet the soil for fertilizer.
_Avoid_: Wet day

### Money and materials

**Purchase**:
Something that was paid for, with its price and, when there is one, its receipt.
_Avoid_: Cost, expense

**Material**:
Something that is bought in an amount and used up on the trees, such as compost, YPM-W or coconut husks.
_Avoid_: Item, supply, product

**Materials in hand**:
What is left of each material. A material is kept in one place for all properties, or separately at each property.
_Avoid_: Stock, inventory

**Count**:
The amount of a material the owner measured by hand on a day. It replaces the calculated amount from that day on.
_Avoid_: Adjustment, correction

### Moving data

**Waiting entry**:
An entry that was added while the phone could not reach the homelab and has not been sent yet.
_Avoid_: Draft, pending entry, unsynced entry

**Export file**:
One file with everything in the app, photos included, that can be loaded back.
_Avoid_: Backup, dump

**Starter file**:
The export file that holds the records from the owner's old notes. It is loaded once.
_Avoid_: Seed, import data
