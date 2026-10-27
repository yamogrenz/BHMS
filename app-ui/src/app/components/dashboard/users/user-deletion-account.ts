import type { User } from '../../../models';

export interface UserDeletionAccount extends User {
  linkedRecords:string[];
  linkedRecordCounts?:Record<string,number>;
}
