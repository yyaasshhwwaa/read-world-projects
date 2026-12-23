// Every app has its own copy of this file in src/app/shared/. If you change it, copy it to the other three apps.
import { Component, inject } from '@angular/core';
import { CallLog } from './interceptors';

/** The "Calls this page made" table at the bottom of every page. */
@Component({
  selector: 'shop-call-log',
  template: `
    <section>
      <h2>Calls this page made</h2>
      <table>
        <tr><th>Time</th><th>Call</th><th>Token sent</th><th>Status</th><th>X-Request-ID</th><th>ms</th></tr>
        @for (call of callLog.calls(); track $index) {
          <tr>
            <td>{{ call.time }}</td>
            <td><code>{{ call.method }} {{ call.url }}</code></td>
            <td>{{ call.tokenSent ? 'yes' : 'no' }}</td>
            <td [class.bad]="call.status >= 400 || call.status === 0">{{ call.status }}</td>
            <td><code>{{ call.requestId }}</code></td>
            <td>{{ call.ms }}</td>
          </tr>
        }
      </table>
      <p class="hint">
        This list lives in this app's memory, so it starts empty every time a page loads.
        To see one request in every container's log, copy its X-Request-ID and run
        <code>./deploy.sh trace &lt;id&gt;</code> in Git Bash.
      </p>
    </section>
  `,
})
export class CallLogTable {
  protected readonly callLog = inject(CallLog);
}
