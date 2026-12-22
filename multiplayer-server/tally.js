/* The private tally for the "AI Notice" thumbs up / thumbs down.
   One vote per device (the page makes up a random id and keeps it): voting again changes that device's vote, it never adds one.
   Only the totals are ever shown, and only to the operator. */
export const MAX_DEVICES = 50000;
export class Tally {
    constructor(data = null) { this.votes = (data && data.votes) || {}; this.n = Object.keys(this.votes).length; }
    vote(device, v) {                                          // v: 1 (approve), -1 (disapprove), 0 (take my vote back); returns true if anything changed
        if (typeof device !== 'string' || !/^[a-zA-Z0-9]{8,40}$/.test(device) || ![1, -1, 0].includes(v)) return false;
        const had = this.votes[device];
        if (v === 0) { if (had === undefined) return false; delete this.votes[device]; this.n--; return true; }
        if (had === undefined && this.n >= MAX_DEVICES) return false;
        if (had === v) return false;
        if (had === undefined) this.n++;
        this.votes[device] = v; return true;
    }
    counts() { let up = 0, down = 0; for (const v of Object.values(this.votes)) { if (v > 0) up++; else down++; } return { up, down, total: up + down }; }
    data() { return { votes: this.votes }; }
}
