import "@fontsource-variable/inter";
import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { settle } from "./lib/telegram";

settle();

mount(App, { target: document.getElementById("app")! });

// installed on the phone (PWA): the service worker keeps the page and the copies seen
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("/sw.js").catch(() => {});
