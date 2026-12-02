"use client";

// Re-export ESM explicite : pas de `require()` synchrone du paquet
// complet, qui annulait le bénéfice de `framer-motion/client`.
export { AnimatePresence } from "framer-motion";
