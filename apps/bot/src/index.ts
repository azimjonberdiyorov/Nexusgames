export function buildRoomInviteLink(botUsername: string, roomCode: string): string {
  return `https://t.me/${botUsername}?startapp=${encodeURIComponent(`room_${roomCode}`)}`;
}

export function buildTournamentInviteLink(botUsername: string, tournamentId: string): string {
  return `https://t.me/${botUsername}?startapp=${encodeURIComponent(`tour_${tournamentId}`)}`;
}
