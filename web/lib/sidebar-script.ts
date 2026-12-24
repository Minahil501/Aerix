// Plain module (not "use client") so the root layout can inline the script as a string.
export const SIDEBAR_KEY = "aerix:sidebar";

/** Runs before paint: restores a collapsed sidebar without a flash of the open one. */
export const SIDEBAR_INIT_SCRIPT = `try{if(localStorage.getItem("${SIDEBAR_KEY}")==="collapsed")document.documentElement.dataset.sidebar="collapsed"}catch(e){}`;
