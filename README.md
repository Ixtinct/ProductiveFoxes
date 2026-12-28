# Notebook

A dark graph paper notes app with Japanese-inspired line art. It runs in Chrome on Android, Windows and Linux, installs like a normal app and works offline. Each device keeps its own notes.

## Put it online with GitHub Pages

1. Sign in at github.com and create a new **public** repository named `notebook`.
2. On the new repository's page, choose **uploading an existing file**.
3. Unzip this folder, open it, select everything inside it (including the `art`, `fonts` and `icons` folders) and drag it onto the page. `index.html` must sit at the top level, not inside another folder.
4. Choose **Commit changes**.
5. Go to **Settings > Pages**. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
6. After a minute or two, the app is at `https://YOUR-USERNAME.github.io/notebook/`.

The repository and its pictures are public. Your notes are never uploaded to it.

## Install it

Open the address above in Chrome on each device.

- **Pixel:** open the three-dot menu, choose **Add to Home screen**, then **Install**.
- **Windows and Linux:** choose the install icon at the right end of the address bar.

## Move notes between devices

1. Open a note and choose **Send**. For everything at once, choose **Menu > Send whole notebook**.
2. Share it or save it as a file, and get that file to the other device.
3. There, choose **Menu > Open a file**. On a computer you can also drop the file onto the list of notes. On the Pixel, once installed, Notebook also appears when you share a `.notebook.txt` file.

Opening a file only adds notes. It never changes ones you already have, and exact duplicates are skipped.

## Back up

Notes are stored in the browser. **Clearing Chrome's site data, or choosing to clear data when you uninstall, erases them.** Use **Send whole notebook** now and then, and keep the file somewhere safe.

## For whoever edits the code

Plain HTML, CSS and JavaScript. There is no build step and there are no dependencies.

| File | What it does |
| --- | --- |
| `app.js` | Notes, editor, search, sending and opening files |
| `app.css` | Look. Watermark and papyrus strength are at the top |
| `sw.js` | Offline support and files shared from Android |
| `manifest.webmanifest` | Name, icons and install settings |
| `art/` | Watermarks: white and red on pure black, 1200 x 1520 (`coast.webp` is wide) |

- Run it locally with `python3 -m http.server`, then open `http://localhost:8000`.
- To add a picture: put it in `art/`, add it to `PICS` in `app.js`, add an `.i-name` rule in `app.css`, and add it to `FILES` in `sw.js`.
- To add a color: add it to `COLORS` in `app.js`, and add `body.name`, `.n.name` and `.sw.name` rules in `app.css`.
- Notes are stored in `localStorage` under `notebook:note:<id>`. Don't rename that prefix or existing notes will disappear from view.
- Commit to `main` to publish. Devices pick up the new version the next time the app is opened online.

## Credits

- The village scene is made from *Enoshima in Sagami Province* by Katsushika Hokusai, about 1830 (public domain). `coast-tall.webp` rearranges it for phones.
- The other pictures were drawn for this app.
- Handwriting font: Kalam, under the SIL Open Font License (`fonts/KALAM-LICENSE.txt`).
