import { mount } from "svelte";
import "./base.css";
import Site from "./open/Site.svelte";

mount(Site, { target: document.getElementById("app")! });
