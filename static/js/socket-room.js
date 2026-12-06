export function createRoomController({ socket, actionHistory, canvas, membersList, roomInput, nameInput, joinRoomButton, setStatus, t }) {
  let currentRoom = null;
  let desiredRoom = null;
  let name = "";
  const replaceHistory = ({ room, history }) => {
    if (room !== desiredRoom) return;
    currentRoom = room;
    actionHistory.splice(0, actionHistory.length, ...history);
    canvas.redrawHistory();
  };
  function join() {
    if (!desiredRoom) return;
    const requestedRoom = desiredRoom;
    socket.emit("join_room", { room: requestedRoom, name }, (result) => {
      if (requestedRoom !== desiredRoom) return;
      if (result?.ok && result.room === desiredRoom) {
        currentRoom = result.room;
        setStatus(`${t("room_joined")} ${currentRoom}`, "ready");
      } else setStatus(t("room_error"), "error");
    });
  }
  function selectRoom(room, displayName) {
    desiredRoom = room;
    name = displayName;
    currentRoom = null;
    if (socket.connected) join();
    else setStatus(t("room_disconnected"), "error");
  }
  function bindEvents() {
    socket.on("action_history", replaceHistory);
    socket.on("history_limit", (data) => {
      replaceHistory(data);
      setStatus(t("history_limit"), "error");
    });
    socket.on("draw_line", ({ room, action }) => {
      if (room !== currentRoom) return;
      actionHistory.push(action);
      canvas.applyAction(action);
    });
    socket.on("finish_shape", ({ room, action }) => {
      if (room === currentRoom) canvas.replaceStroke(action);
    });
    socket.on("fill", ({ room, action }) => {
      if (room !== currentRoom) return;
      actionHistory.push(action);
      canvas.applyAction(action);
    });
    socket.on("room_members", ({ room, members }) => {
      if (membersList && room === desiredRoom) membersList.textContent = `${t("hud_members")}：${members.join("，")}`;
    });
    socket.on("disconnect", () => {
      currentRoom = null;
      setStatus(t("room_disconnected"), "error");
    });
    socket.on("connect", join);
    socket.on("connect_error", () => {
      if (desiredRoom) setStatus(t("room_disconnected"), "error");
    });
    joinRoomButton?.addEventListener("click", () => {
      selectRoom(roomInput.value.trim() || "lobby", nameInput.value.trim() || t("anonymous"));
    });
  }
  return { bindEvents, selectRoom, getCurrentRoom: () => currentRoom, isJoining: () => !!desiredRoom && !currentRoom };
}
