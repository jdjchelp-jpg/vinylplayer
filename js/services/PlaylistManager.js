export class PlaylistManager {
    constructor() {
        this.playlist = [];
        this.currentTrackIndex = 0;
        this.isChangingTrack = false;
        // Legacy support mapping
        this.queue = this.playlist;
    }

    // Legacy method support if needed, or migration
    get queue() {
        return this.playlist;
    }
    set queue(val) {
        this.playlist = val;
    }

    addTracks(tracks) {
        // Find if we already have these tracks to avoid duplicates? 
        // For now, let's just append.
        const wasEmpty = this.playlist.length === 0;
        this.playlist = [...this.playlist, ...tracks];
        if (wasEmpty) this.currentTrackIndex = 0;
    }

    // Support for single item add (migration helper)
    addToQueue(item) {
        this.playlist.push(item);
        if (this.currentTrackIndex === -1 || this.playlist.length === 1) {
            this.currentTrackIndex = 0;
        }
    }

    getCurrentTrack() {
        if (this.currentTrackIndex < 0 || this.currentTrackIndex >= this.playlist.length) return null;
        const track = this.playlist[this.currentTrackIndex];
        if (track && track.file && !track.source) {
            // Create URL only when requested
            track.source = URL.createObjectURL(track.file);
            track.id = track.source; // Ensure ID is set for local files
        }
        return track;
    }

    hasNextTrack() {
        return this.currentTrackIndex < this.playlist.length - 1;
    }

    nextTrack() {
        if (this.hasNextTrack()) {
            // Revoke URL of previous track if it was a local file to save memory
            // But be careful if we want to go back. 
            // Better: only revoke if we are sure we won't need it soon, or just keep it until clear().
            // Let's keep URLs for now to allow back/forth without flashing/re-loading.

            this.currentTrackIndex++;
            return this.getCurrentTrack();
        } else if (this.playlist.length > 0) {
            // Optional: Loop to beginning
            this.currentTrackIndex = 0;
            return this.getCurrentTrack();
        }
        return null;
    }

    // Added for backward compatibility with VinylPlayer.js
    next() {
        return this.nextTrack();
    }

    // Added for backward compatibility with VinylPlayer.js
    previous() {
        if (this.currentTrackIndex > 0) {
            // Revoke current
            const currentTrack = this.playlist[this.currentTrackIndex];
            if (currentTrack && currentTrack.source && currentTrack.file) {
                URL.revokeObjectURL(currentTrack.source);
                currentTrack.source = '';
            }

            this.currentTrackIndex--;
            return this.getCurrentTrack();
        }
        return null;
    }

    // Move the track at `from` to position `to`, keeping currentTrackIndex
    // pointing at the same track. Returns true when the playlist changed.
    move(from, to) {
        if (from < 0 || from >= this.playlist.length || to < 0 || to >= this.playlist.length || from === to) return false;
        const [track] = this.playlist.splice(from, 1);
        this.playlist.splice(to, 0, track);
        if (this.currentTrackIndex === from) {
            this.currentTrackIndex = to;
        } else if (from < this.currentTrackIndex && to >= this.currentTrackIndex) {
            this.currentTrackIndex--;
        } else if (from > this.currentTrackIndex && to <= this.currentTrackIndex) {
            this.currentTrackIndex++;
        }
        return true;
    }

    moveToTop(index) {
        return this.move(index, 0);
    }

    moveToEnd(index) {
        return this.move(index, this.playlist.length - 1);
    }

    // Queue the track at `index` to play right after the current track.
    playNextAt(index) {
        if (index <= this.currentTrackIndex || index >= this.playlist.length) return false;
        const [track] = this.playlist.splice(index, 1);
        this.playlist.splice(this.currentTrackIndex + 1, 0, track);
        return true;
    }

    // Returns { wasPlaying: bool, nextIndex: int } so caller can decide what to play.
    removeAt(index) {
        if (index < 0 || index >= this.playlist.length) return null;

        const track = this.playlist[index];
        if (track.source && track.file) {
            URL.revokeObjectURL(track.source);
        }

        this.playlist.splice(index, 1);

        const wasPlaying = index === this.currentTrackIndex;
        // Adjust currentTrackIndex after removal
        if (index < this.currentTrackIndex) {
            this.currentTrackIndex--;
        } else if (wasPlaying) {
            // Clamp to valid range
            this.currentTrackIndex = Math.min(this.currentTrackIndex, this.playlist.length - 1);
        }

        return { wasPlaying, nextIndex: this.currentTrackIndex };
    }

    clear() {
        // Revoke all
        this.playlist.forEach(track => {
            if (track.source && track.file) {
                URL.revokeObjectURL(track.source);
            }
        });
        this.playlist = [];
        this.currentTrackIndex = 0;
    }


}
