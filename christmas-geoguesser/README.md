# Family Photo Guesser

GeoGuessr with your own photos. The host runs the game on a laptop; everyone else joins from a phone or laptop.

## 1. Set up Firebase (free, once)

1. Go to https://console.firebase.google.com and create a project. You can leave Google Analytics off. Stay on the free Spark plan.
2. Open **Realtime Database**, choose **Create Database**, and start in **locked mode**.
3. On the database's **Rules** tab, replace everything with the contents of `database.rules.json` and press **Publish**.
4. Open **Authentication**, press **Get started**, then under **Sign-in method** enable **Anonymous**. Players won't see a login.
5. Open **Project settings**, and under **Your apps** add a **Web** app (the `</>` icon). Skip Firebase Hosting.
6. Copy the values it shows into `config.js`. If `databaseURL` is missing, copy it from the top of the Realtime Database page.

The `apiKey` in `config.js` only identifies your project and is meant to be public. GitHub may email you about it; the rules from step 3 are what protect the game.

## 2. Put it on GitHub Pages

1. Create a **public** repository and upload every file in this folder.
2. In the repository, open **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`.
3. After a minute or so the game is at `https://YOUR-NAME.github.io/REPO-NAME/`, and the host page is at `.../host.html`.

Your photos are never part of the repository.

## 3. Add photos

Open the **live** `host.html` on the laptop you'll use on the day, and add your photos there. They're saved in that one browser, so don't use a private window. Locations are read from the photo when available; otherwise search for a place, paste coordinates or click the map.

**Save a backup** downloads your photos and locations as one file, which you can restore in another browser.

## 4. Play

1. Press **Open the game**. Players scan the QR code or open the link.
2. Pick the number of rounds and time limit, then **Start the game**.
3. Keep the host page open throughout. If it closes by accident, reopen it and the game carries on.

- Closer guesses score more, up to 5,000 points a round. Highest total wins.
- A round ends when everyone has guessed, time runs out, or the host presses **End round now**.
- If time runs out, a pin that was placed still counts.
- Click a player's name on the host page to remove them.
- When you're finished, **Close this room** deletes the game's data from Firebase.

## Good to know

- Each photo is sent to Firebase when its round starts, and its location only when the round ends. Anyone with the room code could join and see the current photo.
- Place searches on the host page go to OpenStreetMap. Maps come from Esri.
- GeoGuessr doesn't publish its formula. This uses the community-derived one for world maps: `5000 × e^(−10 × km ÷ 14916.862)`.
- To show kilometres, change `units` in `config.js`.
