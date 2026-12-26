import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '@users/guards/jwt-auth.guard';
import { UserRolesGuard } from '@users/guards/user-roles.guard';
import { UserRoleEnum } from '@users/utils/user-role.enum';
import { Roles } from '@users/utils/roles.decorator';
import { PROJECT_FILE_BYTES, ProjectEdit } from '@actograph/core';
import { ProjectsService } from './projects.service';

type Auth = { user: { id: number } };
function bodyKeys(body: unknown, keys: string[]) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => !keys.includes(k))
  )
    throw new BadRequestException('PROJECT_INVALID');
}

@Controller('projects')
@UseGuards(JwtAuthGuard, UserRolesGuard)
@Roles(UserRoleEnum.User)
export class ProjectsController {
  constructor(private readonly service: ProjectsService) {}
  @Get()
  list(@Req() r: Auth) {
    return this.service.run((m) => this.service.list(m, r.user.id));
  }
  @Get('observation/:id')
  containing(@Req() r: Auth, @Param('id', ParseIntPipe) id: number) {
    return this.service.run((m) => this.service.list(m, r.user.id, id));
  }
  @Post()
  create(@Req() r: Auth, @Body() edit: ProjectEdit) {
    return this.service.run((m) => this.service.create(m, r.user.id, edit));
  }
  @Post('preview')
  preview(@Req() r: Auth, @Body() body: { observationIds: number[] }) {
    bodyKeys(body, ['observationIds']);
    return this.service.run((m) =>
      this.service.preview(m, r.user.id, body.observationIds),
    );
  }
  @Post('import')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: PROJECT_FILE_BYTES, files: 1, fields: 0 },
    }),
  )
  importFile(@Req() r: Auth, @UploadedFile() file: Express.Multer.File) {
    if (!file?.originalname.toLowerCase().endsWith('.jproject'))
      throw new BadRequestException('PROJECT_FILE_INVALID');
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(file.buffer);
    } catch {
      throw new BadRequestException('PROJECT_FILE_INVALID');
    }
    return this.service.run((m) =>
      this.service.importFile(m, r.user.id, content),
    );
  }
  @Get(':id')
  read(@Req() r: Auth, @Param('id', ParseIntPipe) id: number) {
    return this.service.run((m) => this.service.read(m, r.user.id, id));
  }
  @Get(':id/analysis')
  analysis(@Req() r: Auth, @Param('id', ParseIntPipe) id: number) {
    return this.service.run((m) => this.service.analysis(m, r.user.id, id));
  }
  @Get(':id/export')
  @Header('Content-Type', 'application/json; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="project.jproject"')
  exportFile(@Req() r: Auth, @Param('id', ParseIntPipe) id: number) {
    return this.service.run((m) => this.service.exportFile(m, r.user.id, id));
  }
  @Patch(':id')
  update(
    @Req() r: Auth,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { revision: string; edit: ProjectEdit },
  ) {
    bodyKeys(body, ['revision', 'edit']);
    return this.service.run((m) =>
      this.service.update(m, r.user.id, id, body.revision, body.edit),
    );
  }
  @Post(':id/copy')
  copy(
    @Req() r: Auth,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { revision: string; name: string },
  ) {
    bodyKeys(body, ['revision', 'name']);
    return this.service.run((m) =>
      this.service.copy(m, r.user.id, id, body.revision, body.name),
    );
  }
  @Delete(':id')
  remove(
    @Req() r: Auth,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { revision: string },
  ) {
    bodyKeys(body, ['revision']);
    return this.service.run((m) =>
      this.service.remove(m, r.user.id, id, body.revision),
    );
  }
}
