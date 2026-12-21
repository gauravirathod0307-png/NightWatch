import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

interface RouteTransitionBarProps {
  routeKey: string;
  label: string;
}

export function RouteTransitionBar({
  routeKey,
  label,
}: RouteTransitionBarProps) {
  const [visible, setVisible] = useState(false);
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    setVisible(true);
    setRunId((n) => n + 1);
    const timer = window.setTimeout(() => {
      setVisible(false);
    }, 680);
    return () => window.clearTimeout(timer);
  }, [routeKey]);

  return (
    <AnimatePresence>
      {visible && (
        <div
          className="nw-route-transition-wrap"
          aria-hidden="true"
          key={runId}
        >
          {/* Full-height vertical yellow laser beam sweeping left -> right */}
          <motion.div
            className="nw-laser-sweep"
            initial={{ x: "-10vw", opacity: 0.95 }}
            animate={{ x: "110vw", opacity: [1, 1, 0] }}
            transition={{
              x: { duration: 0.56, ease: [0.22, 1, 0.36, 1] },
              opacity: { duration: 0.62, times: [0, 0.8, 1] },
            }}
          >
            <span className="nw-laser-trail" />
            <span className="nw-laser-core" />
          </motion.div>

          {/* Compact route label pill */}
          <motion.div
            className="nw-route-indicator-pill"
            initial={{ opacity: 0, y: -10, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.92 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            <span className="nw-route-dot" />
            <span>{label}</span>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
