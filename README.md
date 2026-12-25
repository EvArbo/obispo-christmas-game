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

**Several photos of one place:** press **Group photos**, click the ones that belong together, then **Group**. They become one round with one location, and players flip or swipe between them. You can also click a photo and choose **Add photos of this place**. To undo it, click the group, pick a photo and choose **Make its own round**. A round can have up to 8 photos.

**Save a backup** downloads your photos and locations as one file, which you can restore in another browser.

## 4. Play

1. Press **Open the game**. Players scan the QR code or open the link.
2. Pick the number of rounds and time limit, then **Start the game**.
   Rounds you haven't played yet come up first. **Reset played rounds** in the lobby makes them all count as new again.
3. Keep the host page open throughout. If it closes by accident, reopen it and the game carries on.

- Closer guesses score more, up to 5,000 points a round. How fast points drop with distance is up to you (see Settings). Highest total wins.
- The first ten players to press **Guess** get a speed bonus: up to 250 points for the first, 225 for the second, down to 25 for the tenth. It shrinks along with the round score, so a wild guess earns almost nothing for being quick. With the starting settings, being first is worth about 45 miles: anyone closer by more than that still scores higher.
- In a team game, once everyone on one team has pressed **Guess**, the clock drops to 30 seconds for the others. It never adds time.
- **Undo** next to a locked-in guess takes it back so the pin can move. Pressing **Guess** again counts as guessing at that moment for the speed bonus. The last player to guess ends the round, so they can't undo.
- With **teams** (2 to 8, chosen in the lobby), everyone still guesses and only the team's best score of the round counts. Press **Choose the teams** to move people or shuffle.
- A round ends when everyone has guessed, time runs out, or the host presses **End round now**.
- **End the game** stops early and shows the winner. A round still being played then doesn't count.
- If time runs out, a pin that was placed still counts, without a speed bonus.
- Press **×** next to a player to remove them (on the results screen: **Remove a player**, below the scores). They can join again with the code and keep their score.
- The room code and QR code stay on the host's screen during the game. Click them for a big version. People can join at any point, starting from 0.
- Closing the page, reloading or losing the connection is fine: opening the link again carries on. On another phone or browser, enter the same name and press **That's me, let me back in**.
- On phones, **Hide** folds away the round and clock at the top.
- The winning page on the host's screen rolls the photos from that game up both sides, like film credits.
- When you're finished, **Close this room** deletes the game's data from Firebase.

### Settings

Open **Settings** in the lobby, during a round or on the results screen. They're remembered in your browser.

- **Time per round**: 30 seconds to 10 minutes, or no limit. With no limit, a round ends when everyone has guessed, a team's countdown runs out, or you press **End round now**.
- **Distance for half points**: how strict the scoring is. A guess this far away gets 2,500 points, twice as far 1,250, and so on, so lower is stricter. Starts at 642 miles, like GeoGuessr's world map. If your photos are all from one region, try 50 to 200.
- **Hot streak range**: how close a guess must be to keep a streak going. Starts at 50 miles.
- **Speed bonus**: points for the first to guess, from 0 to 2,000. Starts at 250.
- **Countdown**: seconds left once a whole team has guessed. Starts at 30; 0 turns it off.

- **Music and sound effects volume**: change as you move the slider.

During a round, a new round time or countdown applies right away (if that cuts the round short, everyone still gets 5 seconds). The distance for half points, hot streak range and speed bonus apply from the next round.

### Sound

Music and effects play only from the host page, so connect that laptop to a speaker. **Sound on** in the corner mutes everything. The carols are traditional tunes, played by the browser itself (see `sound.js`).

### Modifiers

Set these in the lobby for the first round, or on the results screen for the next one. Players see them at the top of the screen.

- **2× points**: the next round is worth double.
- **Speed is key**: the speed bonus goes up to 1,000 points for the first, 900 for the second, down to 100 for the tenth (or double your usual bonus, if that's more). One round only.
- **Hot streaks**: every round in a row with a guess inside the hot streak range adds 10% to your next score, up to 50%. A guess outside it resets the streak. Stays on until you switch it off. In a team game the streak belongs to the team.
- **Swap players** (team games): move players between teams from the next round on. Teams keep the points they already have.

The starting numbers are at the top of `scoring.js`.

## Good to know

- A round's photos are sent to Firebase just before it starts (while the previous results are showing), and the location only when the round ends. Anyone with the room code could join and see the current photo.
- Place searches on the host page go to OpenStreetMap. Maps come from Esri.
- GeoGuessr doesn't publish its formula. This uses the community-derived one for world maps: `5000 × e^(−10 × km ÷ 14916.862)`, which is the same as half points at 1,034 km.
- To show kilometres, change `units` in `config.js`.
