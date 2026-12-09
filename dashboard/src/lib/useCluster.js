import { useEffect, useRef, useState } from "react";
import { findLeader } from "./api";

// Keeps a WebSocket open to the leader master and re-discovers the leader whenever it drops.
export function useCluster() {
  const [state, setState] = useState(null);
  const [connected, setConnected] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    let ws, timer;
    const connect = async () => {
      const base = await findLeader();
      if (!alive.current) return;
      if (!base) { setConnected(false); timer = setTimeout(connect, 1500); return; }
      ws = new WebSocket(base.replace("http", "ws") + "/ws");
      ws.onmessage = (m) => { setConnected(true); setState(JSON.parse(m.data)); };
      ws.onclose = () => { setConnected(false); if (alive.current) timer = setTimeout(connect, 1000); };
      ws.onerror = () => ws.close();
    };
    connect();
    return () => { alive.current = false; clearTimeout(timer); ws && ws.close(); };
  }, []);
  return { state, connected };
}
