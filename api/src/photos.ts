import { Controller, Delete, Get, HttpCode, Injectable, Module, Param, Put, Query, Req, Res } from '@nestjs/common';
import sharp, { type Sharp } from 'sharp';
import { z } from 'zod';
import { type Caller, Me, parse, Problem, Public, Roles } from './common.js';
import { Db } from './db.js';
import { IdentityModule, IdentityService } from './identity.js';
import { ListingsModule, ListingsService } from './listings.js';

export const MAX_UPLOAD = 8 * 1024 * 1024;

const jpeg = (i: Sharp, quality: number) => i.flatten({ background: '#fff' }).jpeg({ quality, mozjpeg: true }).toBuffer();

/** Produce and profile pictures. Kept in the database for the demo; a real launch would use object storage. */
@Injectable()
export class PhotosService {
  constructor(private db: Db, private listings: ListingsService, private identity: IdentityService) {}

  async save(me: Caller, listing: string, upload: unknown) {
    await this.listings.requireOpen(me, listing); // before the slow work
    const [full, thumb] = await this.redraw(upload, async (image) => {
      const at = (px: number, quality: number) => jpeg(image.clone().resize(px, px, { fit: 'inside', withoutEnlargement: true }), quality);
      const large = await at(1000, 70), small = await at(480, 65);
      return [large.length > 150 * 1024 ? await at(800, 55) : large, small]; // ADR-008: at most about 150 KB
    });
    return this.db.tx(async (sql) => {
      const [{ id }] = await sql.query('INSERT INTO listings.photos (listing_id, full_jpeg, thumb_jpeg) VALUES ($1,$2,$3) ON CONFLICT (listing_id) DO UPDATE SET id=gen_random_uuid(), full_jpeg=$2, thumb_jpeg=$3 RETURNING id', [listing, full, thumb]);
      return this.listings.setPhoto(sql, me, listing, id);
    });
  }
  /** Redrawing a picture also drops its hidden data, which can include where it was taken (QR06). */
  private async redraw<T>(upload: unknown, draw: (image: Sharp) => Promise<T>): Promise<T> {
    if (!Buffer.isBuffer(upload) || !upload.length) throw new Problem(415, 'not_a_photo', 'Send a JPEG, PNG or WebP picture');
    try {
      const image = sharp(upload, { limitInputPixels: 50_000_000 }).rotate();
      if (!['jpeg', 'png', 'webp'].includes((await image.metadata()).format ?? '')) throw new Error('format');
      return await draw(image);
    } catch { throw new Problem(415, 'not_a_photo', 'That file is not a picture we can read. Use JPEG, PNG or WebP.'); }
  }
  async saveProfile(me: Caller, upload: unknown) {
    return this.identity.setPhoto(me.id, await this.redraw(upload, (i) => jpeg(i.resize(320, 320, { fit: 'cover' }), 75)));
  }
  remove(me: Caller, listing: string) {
    return this.db.tx(async (sql) => {
      await this.listings.setPhoto(sql, me, listing, null);
      await sql.query('DELETE FROM listings.photos WHERE listing_id=$1', [listing]);
    });
  }
  async read(id: string, small: boolean) {
    const [p] = await this.db.query(`SELECT ${small ? 'thumb_jpeg' : 'full_jpeg'} AS jpeg FROM listings.photos p
      JOIN listings.listings l ON l.id = p.listing_id WHERE p.id=$1 AND l.status <> 'hidden'`, [id]);
    const found = p?.jpeg ?? await this.identity.photo(id);
    if (!found) throw new Problem(404, 'not_found', 'No such photo');
    return Buffer.from(found);
  }
}

const id = (v: string) => parse(z.object({ id: z.uuid() }), { id: v }).id;
@Controller('v1')
class PhotosController {
  constructor(private s: PhotosService, private identity: IdentityService) {}
  @Put('me/photo') putMe(@Me() me: Caller, @Req() req: any) { return this.s.saveProfile(me, req.body); }
  @Delete('me/photo') delMe(@Me() me: Caller) { return this.identity.setPhoto(me.id, null); }
  @Roles('farmer') @Put('listings/:id/photo') put(@Me() me: Caller, @Param('id') i: string, @Req() req: any) { return this.s.save(me, id(i), req.body); }
  @Roles('farmer') @HttpCode(204) @Delete('listings/:id/photo') async del(@Me() me: Caller, @Param('id') i: string) { await this.s.remove(me, id(i)); }
  // Public because <img> cannot send a token. The ID cannot be guessed, and changes with every new picture.
  @Public() @Get('photos/:id') async get(@Param('id') i: string, @Query('size') size: string, @Res() res: any) {
    const jpeg = await this.s.read(id(i), size === 'small');
    res.set({ 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'cross-origin' }).send(jpeg);
  }
}
@Module({ imports: [IdentityModule, ListingsModule], controllers: [PhotosController], providers: [PhotosService] })
export class PhotosModule {}
