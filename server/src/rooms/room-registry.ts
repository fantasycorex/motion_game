import type { PeerRole, RoomState } from '@motion-game/shared-types';

interface RoomPeers {
  phone?: string;
  game?: string;
}

export class RoomRegistry {
  private readonly rooms = new Map<string, RoomPeers>();

  join(roomCode: string, role: PeerRole, socketId: string): { ok: true; state: RoomState } | { ok: false; error: string } {
    const peers = this.rooms.get(roomCode) ?? {};
    const occupiedBy = peers[role];
    if (occupiedBy && occupiedBy !== socketId) {
      return { ok: false, error: `A ${role} is already connected to this room` };
    }
    peers[role] = socketId;
    this.rooms.set(roomCode, peers);
    return { ok: true, state: this.state(roomCode) };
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
    };
  }
}
