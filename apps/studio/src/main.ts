import "@lunora/studio/styles.css";
import { mountStudio } from "@lunora/studio/mount";

// The console talks to its own origin, where the Worker forwards `/_lunora/*` to the app and puts the admin token on every call.
// The value below only keeps the console from asking for a token; it is not a credential and the app would refuse it.
mountStudio({ adminToken: "added-by-the-worker", container: "#root" });
