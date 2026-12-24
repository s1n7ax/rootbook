# Running Rootbook

Rootbook is one container. It listens on one port, keeps everything in one folder, and needs one password.

| It needs            | Value                                                              |
| ------------------- | ------------------------------------------------------------------ |
| Image               | `ghcr.io/s1n7ax/rootbook:latest`, for Intel/AMD and ARM            |
| Port                | `8080`, plain HTTP                                                 |
| Folder              | `/data`, writable for user `65532`                                 |
| `ROOTBOOK_PASSWORD` | The password you sign in with. Rootbook does not start without it. |
| An HTTPS address    | Reminders and offline use need one. See [HTTPS](#https).           |
| Internet access     | For the rain forecast and for sending the reminders.               |

`GET /healthz` answers 204 while Rootbook is running.

## Start it

Put the password in a file that only you can read, for example `rootbook.env`:

```sh
ROOTBOOK_PASSWORD=a long password that you use nowhere else
```

Then start the container. The port is only open on the machine itself, because HTTPS comes in front of it.

```sh
podman run -d --name rootbook --restart unless-stopped \
  -p 127.0.0.1:8080:8080 \
  -v rootbook:/data \
  --env-file rootbook.env \
  ghcr.io/s1n7ax/rootbook:latest
```

The same command works with `docker`. To use a folder of your own instead of a volume, make it writable for the container's user: with Podman, write `-v /path/to/folder:/data:U`, and with Docker, run `chown 65532:65532 /path/to/folder` once.

Keep the folder on a local disk. SQLite's write-ahead log does not work over a network file system.

## HTTPS

With Tailscale, one command gives Rootbook an HTTPS address that every device in your tailnet trusts. HTTPS certificates must be enabled for the tailnet.

```sh
tailscale serve --bg 8080
```

It prints the address, which looks like `https://machine.tailnet-name.ts.net`, and it still works after a restart of the machine.

Any other reverse proxy works too. It must send the `X-Forwarded-Proto: https` header and pass on the original `Host`. Photos and export files are sent in one piece, so also allow large uploads.

## Set up the phone

1. Open the HTTPS address and sign in.
2. Add the app to the home screen. On an iPhone, tap Share and then "Add to Home Screen". It needs iOS 16.4 or later, and reminders only work in the app that you open from the home screen.
3. Under More, Settings, turn on the reminders and send a test notification. Do this on every device that should get them.
4. Under More, Properties, set the location of each property, so that Rootbook can ask for its rain forecast. The location is rounded to about 1 km before it is sent to [Open-Meteo](https://open-meteo.com/).

If you have an export file, load it under More, Settings, Export file.

## Backups

"Download export file" under More, Settings gives one file with every record and every photo. Loading it into an empty Rootbook brings everything back.

To back up the folder instead, stop the container first, and copy all of `/data`. It also holds the keys that the reminders are signed with. An export file does not hold them, so after moving to a new folder, turn the reminders on again on each device.

## Updates

Start the container with the newer image. Rootbook brings its records up to date when it starts, all of them or none. An older version cannot use them after that, so download an export file before you update. A newer Rootbook also loads the export files of older ones.

## Other settings

These have defaults that fit the container.

| Setting                 | Default                                  | What it is                             |
| ----------------------- | ---------------------------------------- | -------------------------------------- |
| `ROOTBOOK_DATA`         | `/data`                                  | The folder that everything is kept in. |
| `ROOTBOOK_ADDR`         | `:8080`                                  | The address and port it listens on.    |
| `ROOTBOOK_FORECAST_URL` | `https://api.open-meteo.com/v1/forecast` | The weather service.                   |

To change the password, change `ROOTBOOK_PASSWORD` and start the container again. That signs out every device. Changes that a device has not sent yet stay on it, and are sent after you sign in there again.

## The image

GitHub Actions builds the image after every change on `main`, and publishes it with two tags: `latest`, and the id of the commit. A new package on GitHub is private. Make it public once, on the package's page under Package settings, Change visibility. Without that, the homelab has to sign in to `ghcr.io` before it can download the image.
