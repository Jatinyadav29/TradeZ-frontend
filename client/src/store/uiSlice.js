import { createSlice } from "@reduxjs/toolkit";

// Redux holds UI state only; server data lives in TanStack Query (ADR-6).
const uiSlice = createSlice({
  name: "ui",
  initialState: {
    /** null = the user's default account */
    accountId: null,
  },
  reducers: {
    setAccountId(state, action) {
      state.accountId = action.payload;
    },
  },
});

export const { setAccountId } = uiSlice.actions;
export default uiSlice.reducer;
