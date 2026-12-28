package com.darkly.nessari;

/** Keeps Nessari Solo awake in the background, like KeepAlive does for her first app. */
public class SoloKeepAlive extends KeepAlive {
    @Override void hosts() { Solo.start(this); }
    @Override Class<?> window() { return SoloActivity.class; }
}
