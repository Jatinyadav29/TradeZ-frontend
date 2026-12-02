import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAppAuth } from "../api/auth-context";

const DemoBanner = () => {
  const { exitDemo } = useAppAuth();
  const navigate = useNavigate();
  return (
    <div className="mx-4 sm:mx-6 mt-3 px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
      <span className="text-emerald-300 font-medium">
        You're viewing a read-only demo with 2,200 sample trades.
      </span>
      <span className="flex items-center gap-3">
        <button
          onClick={() => {
            exitDemo();
            navigate("/");
          }}
          className="text-gray-400 hover:text-white font-bold"
        >
          Exit demo
        </button>
        <Link to="/sign-up" className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-black">
          Sign up free
        </Link>
      </span>
    </div>
  );
};

export default DemoBanner;
