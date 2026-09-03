import type { ControlMode, PeerRole, RoomState } from '@motion-game/shared-types';

interface RoomPeers {
  phone?: string;
  game?: string;
  controlMode?: ControlMode;
}

export class RoomRegistry {
  private readonly rooms = new Map<string, RoomPeers>();

  join(roomCode: string, role: PeerRole, socketId: string, controlMode: ControlMode = 'full-body'): { ok: true; state: RoomState } | { ok: false; error: string } {
    const peers = this.rooms.get(roomCode) ?? {};
    const occupiedBy = peers[role];
    if (occupiedBy && occupiedBy !== socketId) {
      return { ok: false, error: `A ${role} is already connected to this room` };
    }
    peers[role] = socketId;
    if (role === 'game') peers.controlMode = controlMode;
    this.rooms.set(roomCode, peers);
    return { ok: true, state: this.state(roomCode) };
  }

  setMode(roomCode: string, mode: ControlMode): RoomState {
    const peers = this.rooms.get(roomCode);
    if (peers) peers.controlMode = mode;
    return this.state(roomCode);
  }

  leave(roomCode: string, role: PeerRole, socketId: string): RoomState {
    const peers = this.rooms.get(roomCode);
    if (peers?.[role] === socketId) delete peers[role];
    if (peers && !peers.phone && !peers.game) this.rooms.delete(roomCode);
    return this.state(roomCode);
  }

  state(roomCode: string): RoomState {
    const peers = this.rooms.get(roomCode);
    return {
      roomCode,
      phoneConnected: Boolean(peers?.phone),
      gameConnected: Boolean(peers?.game),
      controlMode: peers?.controlMode ?? 'full-body',
    };
  }
}
