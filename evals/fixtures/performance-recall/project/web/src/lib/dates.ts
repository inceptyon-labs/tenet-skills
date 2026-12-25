import moment from "moment";

export const ago = (iso: string) => moment(iso).fromNow();
