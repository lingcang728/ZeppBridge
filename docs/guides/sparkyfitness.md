# Sync ZeppBridge records to SparkyFitness

[简体中文](sparkyfitness.zh-CN.md)

If you use SparkyFitness to log your meals, you can see your sleep, workouts and steps from Zepp there too. You connect your Zepp account in ZeppBridge. SparkyFitness uses a read-only token to import records from the ZeppBridge server you run. What you see depends on what your watch recorded and what ZeppBridge has already synced.

This integration is available as an experimental feature in SparkyFitness v1.13.0 and later. [Release notes](https://github.com/CodeWithCJ/SparkyFitness/releases/tag/v1.13.0)

## 1. Get SparkyFitness ready

- **New to SparkyFitness?** Follow its Docker installation guide on a computer, home server or NAS that stays on. Once you can open and sign in to the SparkyFitness web app, come back for step 2. [Install SparkyFitness](https://codewithcj.github.io/SparkyFitness/install/docker-compose)
- **Already using SparkyFitness?** Check that your SparkyFitness server is on v1.13.0 or later, then go straight to step 2. If ZeppBridge is already syncing in Docker and serving records, skip to [step 4](#4-add-zeppbridge-in-sparkyfitness).

Both services will run in Docker on the same machine. Run the terminal commands there. You'll need Docker Compose, Git and OpenSSL.

## 2. Find a recent record in ZeppBridge

Open ZeppBridge 3.3.0 or later on your computer. In **Settings → Accounts and devices**, connect your Zepp account and sync it. Pick a night from the past 30 days and note the date you woke up, or note the date of a recent workout. [Download and install ZeppBridge](../../README.md#download-and-install)

Prepare the sign-in files for your server. On Windows or macOS, use **Open the data folder** in ZeppBridge settings. On Linux, the location depends on how you installed the app. [Find the data folder on Linux](linux.md#where-things-go)

- **Use official Zepp authorization.** Complete the authorization in the macOS or Linux desktop app with file storage enabled. On macOS, follow the credential guide. On Linux, quit the app completely, then launch it with `ZEPPBRIDGE_CREDENTIAL_STORE=file zeppbridge`. If you use the AppImage, replace `zeppbridge` at the end of the command with the path to the AppImage. Keep `official.json` and `credentials.json` once you have connected your account. [macOS credential guide](macos-credentials.md#use-a-file-instead-of-keychain)
- **Use Advanced data.** Connect **Advanced data** in the desktop app. After syncing, keep `auth.json` and follow the Docker guide to get your App Token. The Windows desktop app keeps official authorization tokens in Windows Credential Manager. If Windows is your only desktop platform, you can use Advanced data for this setup. [Get your App Token](docker.md#getting-the-credentials-in)

## 3. Start ZeppBridge on the server

Open a terminal on the machine running Docker. This example uses ZeppBridge 3.3.0. If you use a newer desktop release, replace the tag in the download command with your desktop version.

```sh
git clone --depth 1 --branch v3.3.0 https://github.com/lingcang728/ZeppBridge.git
cd ZeppBridge/packaging/docker
mkdir -m 700 -p data
```

1. Quit the desktop app completely. From its data folder, copy `zepp.db` and the files you prepared in step 2 into the server's `data/` directory. Use `official.json` and `credentials.json` for official authorization, or `auth.json` for Advanced data.
2. Create an `.env` file in the current directory with one setting per line.

   - Run `openssl rand -base64 33` to generate a pull token and paste it after `ZEPPBRIDGE_PULL_TOKEN=`. You'll use the same token in SparkyFitness to grant read-only access.
   - Set your time zone with `TZ=`, for example `TZ=Asia/Taipei`.
   - For Advanced data, add a `ZEPPBRIDGE_APP_TOKEN=` line with the App Token from step 2.
   - If you own `data/`, run `id -u` and `id -g` to check your user and group IDs. If they differ from the default of 1000, set `ZEPPBRIDGE_UID=` and `ZEPPBRIDGE_GID=` to your IDs.

   Run `chmod 600 .env` to make the file readable and writable only by you. If you copied `data/credentials.json`, set the same permissions on it.

3. Build the image, run the first sync and start the service SparkyFitness will read from.

   ```sh
   docker compose -p zeppbridge --profile sync build sync
   docker compose -p zeppbridge run --rm --entrypoint zeppbridge-cli -e ZEPPBRIDGE_CREDENTIAL_STORE=file sync sync --mode incremental --json
   docker compose -p zeppbridge --profile serve up -d
   docker compose -p zeppbridge --profile serve ps serve
   ```

   For Advanced data, change `file` to `env` in the second command. Continue once the sync command completes successfully and `serve` shows as running.

4. Use your NAS task scheduler, cron or a systemd timer to run the second command regularly from this directory, with the same credential storage setting. This keeps ZeppBridge up to date with Zepp. [Schedule ZeppBridge syncs](docker.md#scheduling)

## 4. Add ZeppBridge in SparkyFitness

Open SparkyFitness's `docker-compose.yml` and merge in the network settings below. Keep the existing networks and other settings for `sparkyfitness-server` and add `zeppbridge-internal` to its network list. If your ZeppBridge project has a different name, run `docker network ls` and use the network created by that project as `name`.

```yaml
services:
  sparkyfitness-server:
    networks:
      - sparkyfitness-network
      - zeppbridge-internal

networks:
  zeppbridge-internal:
    external: true
    name: zeppbridge_zeppbridge-internal
```

From the **SparkyFitness directory**, run `docker compose up -d sparkyfitness-server` to apply the change. The two services can now talk on a private Docker network, where the ZeppBridge read-only port stays inside Docker.

1. Sign in to SparkyFitness in your browser and open **Settings → External Providers**.
2. Select **Add New Data Provider**, then **ZeppBridge (Amazfit / Zepp)**.
3. Enter `http://serve:43921` in **ZeppBridge URL** and your read-only token in **Pull token**.
4. Turn on **Activate this provider** and select **Add Provider** to start importing the last 30 days. Use **Test connection** on the provider card to check the address and token.

## 5. Check your first record

Find your example in **Check-In → Sleep** on the day you woke up, or look for the workout in **Diary → Exercise**. Once you see the record, edit the provider and set **Sync Frequency** to **Hourly** or **Daily**.

### If you get stuck

- **SparkyFitness can't connect.** Run **Test connection** on the provider card. Check the `http://` at the start of the address, the pull token and the shared network. On a multi-user server, an admin can allow regular accounts to connect by turning on **Allow Private / LAN Recipe Providers** in **Admin → Global Provider Settings**.
- **The connection works, but there are no new records.** Check in the Zepp app that your watch has uploaded the records, then check that the ZeppBridge scheduled sync has succeeded. Once ZeppBridge has the records, select **Sync** on the SparkyFitness provider card.
- **The same night or workout appears twice.** Check whether Apple Health or Health Connect is also importing those records into SparkyFitness. Use one source for those records.

[See the SparkyFitness guide to the ZeppBridge integration](https://github.com/CodeWithCJ/SparkyFitness/blob/v1.13.0/docs/src/features/settings/zeppbridge.md)
