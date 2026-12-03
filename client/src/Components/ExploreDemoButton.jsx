import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAppAuth } from "../api/auth-context";

/** Starts a read-only demo session (no sign-up) and opens the dashboard. */
const ExploreDemoButton = ({ className = "", children = "Explore Demo" }) => {
  const { isSignedIn, startDemo } = useAppAuth();
  const navigate = useNavigate();
  const [state, setState] = useState({
    loading: false,
    waking: false,
    error: null,
  });

  const onClick = async () => {
    if (isSignedIn) return navigate("/app/dashboard");
    setState({ loading: true, waking: false, error: null });
    try {
      await startDemo({
        onRetry: () => setState((s) => ({ ...s, waking: true })),
      });
      navigate("/app/dashboard");
    } catch (err) {
      setState({ loading: false, waking: false, error: err.message });
      return;
    }
    setState({ loading: false, waking: false, error: null });
  };

  return (
    <span className="relative w-full sm:w-auto">
      <button onClick={onClick} disabled={state.loading} className={className}>
        {state.waking
          ? "Server is waking up, retrying…"
          : state.loading
            ? "Loading demo…"
            : children}
      </button>
      {state.error && (
        <span className="absolute left-0 right-0 top-full mt-2 text-xs text-red-400 text-center">
          {state.error}
        </span>
      )}
    </span>
  );
};

export default ExploreDemoButton;
