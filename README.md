# Remove

Click it. Gone. Stays gone.

Remove is a Chrome extension that lets you delete a piece of a web page by clicking it. That piece can be a popup, a sticky banner, a sidebar, a cookie bar, or a "recommended" section. You do not write any filter rules. You point at the thing and click.

The next time you open that site, Remove hides it again on its own.

## What it is for

Some pages are hard to read because a banner sits on top of the article, a sidebar keeps selling something, or a cookie bar covers the bottom of the screen. Ad blockers can hide a lot of that, but picking one exact box usually means digging through advanced settings.

Remove only does this one job. You click the part you want gone, and it stays gone on that site.

It works on normal websites, the kind with an address that starts with `http://` or `https://`. It cannot change Chrome's own pages, such as `chrome://extensions` or the Chrome Web Store. Those pages do not allow extensions to edit them.

## How a removal sticks

When you click something, Remove builds a description of that piece of the page. It prefers an id, then a class name, then a short description of where the piece sits in the page. That description is saved as a rule for the site you are on.

On the next visit, Remove looks for the same piece and hides it. If the site rebuilds the page as you scroll, Remove checks again so a late-loading banner still gets hidden.

Each site has its own list. A rule you make on YouTube does not affect Reddit.

The rules are stored with Chrome sync. If you are signed in to Chrome, the same rules can show up on your other computers. Remove does not send them to any other server. They stay in the browser.

Chrome limits how much sync storage an extension can use. A normal set of rules is small. If you ever collect a very large list, the options page shows how much of that space you are using.

## Install it

You load this folder into Chrome yourself. It is not in the Chrome Web Store yet.

1. Download or clone this repository so the files are in a folder on your computer.
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode**. The switch is in the top corner of that page.
4. Click **Load unpacked** and choose the folder that contains `manifest.json`. That is the root of this project, not a subfolder.
5. Chrome may say it cannot verify where the extension came from. That message shows up for anything you load this way. Click **Keep** if you want to use it.
6. Pin Remove to the toolbar so the red icon stays visible. On the same extensions page, open Remove's details and turn on **Pin to toolbar**.

After that, the icon is there on every normal site.

## Remove something

1. Open the page you want to clean up.
2. Click the Remove icon and choose **Pick element**, or press **Alt+Shift+X**.
3. A bar appears at the top of the page: click an element to delete it, Esc to cancel. The pointer turns into a crosshair.
4. Move the mouse. The piece under the pointer gets a red outline.
5. Click it. It disappears, and Remove saves a rule for that website.
6. Reload the page. The same piece should still be gone.

Press **Esc** if you change your mind before clicking. The outline goes away and nothing is saved.

If the click lands on a tiny bit of text inside a bigger box, only that bit is removed. Click the box itself when you want the whole banner or sidebar gone.

Remove will not let you delete the entire page. The document itself is not a valid target.

## The popup

Click the Remove icon without starting the picker and you get a small window for the site you are on.

- The hostname at the top is the site the list belongs to.
- **On for this site** turns every saved removal on or off for that site only. Turn it off and the hidden pieces come back. Turn it on and they hide again. Other sites are not affected.
- **Pick element** starts the same click-to-remove mode as the keyboard shortcut.
- **Removed on this site** is the list of what you have already deleted there. Each row shows a short label and the rule Remove is using.
- **Restore** deletes that rule and puts the piece back.
- **Re-pick** is for when a site changes its layout and an old rule no longer matches. It drops you back into picker mode so you can click the piece again and replace that rule.
- **Options** opens the full settings page.

## Options

The options page is the list of every site you have cleaned up, not just the one open right now.

- **Sync storage** shows how much of Chrome's sync space the rules are using.
- **Export JSON** downloads a backup of every rule.
- **Import JSON** reads a backup back in. Leave **Merge on import** checked if you want to add those rules to what you already have. Uncheck it if the file should replace your current list.
- Each site shows its rules, a button to disable that site, and a button to clear every rule for that site.

## When a rule stops working

Some sites rename their boxes every time the page loads. A rule that matched yesterday can miss today. Use **Re-pick** on that row and click the piece again.

If a rule hides the wrong thing, open the popup and click **Restore**.

## Privacy

Removing a piece only changes how the page looks in your browser. The site can still load it. Other people do not see your removals. Remove has no account and does not phone home.

## License

MIT. You can use it, change it, and share it. The license text is in `LICENSE`.
