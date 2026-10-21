import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
  styles: [
    `
      .home-link {
        align-self: flex-start;
        border: 0;
        background: none;
        color: #176b65;
        font-weight: 800;
        font-size: 0.78rem;
        padding: 0;
        margin-bottom: 1.5rem;
        cursor: pointer;
      }
      .home-link:hover {
        text-decoration: underline;
      }
    `,
  ],
})
export class App {}
