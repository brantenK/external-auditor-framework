/*
 * Offline boot shim.
 *
 * A double-clicked copy (file://) cannot call the API, so it reads the stamped
 * disk snapshot that sync-all generates next to this file. A served copy skips
 * this entirely: app.js detects the server first and only loads the snapshot
 * when no API answers.
 *
 * Kept in its own file so the page needs no inline script under the CSP.
 */
if (location.protocol === "file:") {
  document.write('<script src="disk-snapshot.js"><\/script>');
}

// Prototype only: shows one of the two proposed looks.
const chosenLook = localStorage.getItem("eafLook");
if (chosenLook) document.documentElement.dataset.look = chosenLook;
