import { Module } from "@nestjs/common";
import { QueuesModule } from "../queues/queues.module";
import { InformationRoutinesService } from "./information-routines.service";

@Module({ imports: [QueuesModule], providers: [InformationRoutinesService], exports: [InformationRoutinesService] })
export class InformationRoutinesModule {}
