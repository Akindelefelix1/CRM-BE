import { Module } from '@nestjs/common';
import { ContactsModule } from '../contacts/contacts.module.js';
import { TeamController } from './team.controller.js';
import { TeamService } from './team.service.js';

@Module({ imports: [ContactsModule], controllers: [TeamController], providers: [TeamService] })
export class TeamModule {}
