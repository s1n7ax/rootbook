# The phone holds a full copy, and every change waits in a queue

Trees stand where the phone may not reach the homelab, and entries with photos must still be possible there. So the web app keeps a full copy of the data on the device and reads only from that copy. Every change, online or not, first goes into a queue on the device and is then sent to the server.

## Considered Options

- **An ordinary online app with an offline form for new entries.** Rejected: two ways to save the same thing, and the due list would be missing or wrong in the garden.
- **An online-only app.** Rejected by the owner, although it is much simpler.

## Consequences

- The device makes the id of each change, so sending it twice changes nothing.
- When two devices change the same record, the change that arrives last wins. That is acceptable with one user.
- Due dates are worked out on the server for reminders and on the device for the offline list. Both use one shared set of test cases.
- iPhones have no background sync, so waiting entries are sent there only while the app is open.
